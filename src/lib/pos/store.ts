// Local-first store: the browser's localStorage is the source of truth, read lazily on the
// client only (the server snapshot is always empty, so SSR and hydration agree).
import { useSyncExternalStore } from "react";

import {
  EMPTY_STATE,
  addQuickSale,
  addToCart,
  completeSale,
  normalizeControl,
  normalizeSettings,
  recordRateChange,
  setCartQuantity,
  validateExchangeRate,
  validateProduct,
  validateSettings,
} from "./logic";
import { initializeRemote, pollRemoteControl, pushToRemote } from "./sync";
import { productsPayload, salePayload, settingsPayload } from "./remote";
import type {
  PaymentMethod,
  PosState,
  Product,
  ProductInput,
  Result,
  Sale,
  Settings,
} from "./types";

const STORAGE_KEY = "pos-data-v1";
const listeners = new Set<() => void>();
let cache: PosState | null = null;

function read(): PosState {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<PosState>) : {};
    // Records saved before the serial/IMEI field existed get an empty one; products saved
    // before currencies existed were priced locally ("AED"/"SDG" were the first currency values).
    cache = {
      products: (Array.isArray(parsed.products) ? parsed.products : []).map((p) => ({
        ...p,
        serial: p.serial ?? "",
        lowStockThreshold:
          typeof p.lowStockThreshold === "number" &&
          Number.isInteger(p.lowStockThreshold) &&
          p.lowStockThreshold >= 0
            ? p.lowStockThreshold
            : null,
        currency:
          p.currency === "import" || (p.currency as string) === "AED"
            ? ("import" as const)
            : ("local" as const),
      })),
      sales: (Array.isArray(parsed.sales) ? parsed.sales : []).map((sale) => ({
        ...sale,
        lines: sale.lines.map((line) => ({ ...line, serial: line.serial ?? "" })),
      })),
      cart: Array.isArray(parsed.cart) ? parsed.cart : [],
      exchangeRate:
        typeof parsed.exchangeRate === "number" && parsed.exchangeRate > 0
          ? parsed.exchangeRate
          : 0,
      settings: normalizeSettings(parsed.settings),
      control: normalizeControl(parsed.control),
    };
  } catch {
    cache = EMPTY_STATE;
  }
  return cache;
}

function write(next: PosState): void {
  cache = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (error) {
    console.error("Could not save POS data", error);
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Keeps two open tabs (e.g. products and cashier) in step.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    cache = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function usePosState(): PosState {
  return useSyncExternalStore(subscribe, read, () => EMPTY_STATE);
}

/** Current data, for event handlers and effects (browser only). */
export function getPosState(): PosState {
  return read();
}

/** Called once after hydration; the local snapshot is available while Sheets loads. */
export function initializePosSync(retry = false): Promise<void> {
  return initializeRemote(read, write, retry);
}

/** Picks up the remote owner's rate, lock and message; called every 30 s while visible. */
export function pollOwnerControl(): Promise<void> {
  return pollRemoteControl(read, write);
}

export const posActions = {
  addProduct(input: ProductInput): Result<{ product: Product }> {
    const state = read();
    const error = validateProduct(input, state.products);
    if (error) return { ok: false, error };
    const product: Product = {
      ...input,
      name: input.name.trim(),
      serial: input.serial.trim(),
      notes: input.notes.trim(),
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    const products = [...state.products, product];
    write({ ...state, products });
    pushToRemote(productsPayload(products));
    return { ok: true, product };
  },

  updateProduct(id: string, patch: Partial<Pick<Product, "price" | "stock">>): Result {
    const state = read();
    const existing = state.products.find((p) => p.id === id);
    if (!existing) return { ok: false, error: "المنتج غير موجود" };
    const product = { ...existing, ...patch };
    const error = validateProduct(product, state.products, id);
    if (error) return { ok: false, error };
    // Never leave more in the cart than the new stock allows.
    const cart = state.cart
      .map((i) =>
        i.productId === id ? { ...i, quantity: Math.min(i.quantity, product.stock) } : i,
      )
      .filter((i) => i.quantity > 0);
    const products = state.products.map((p) => (p.id === id ? product : p));
    write({ ...state, cart, products });
    pushToRemote(productsPayload(products));
    return { ok: true };
  },

  deleteProduct(id: string): Result {
    const state = read();
    if (!state.products.some((p) => p.id === id)) return { ok: false, error: "المنتج غير موجود" };
    const products = state.products.filter((p) => p.id !== id);
    write({ ...state, products, cart: state.cart.filter((i) => i.productId !== id) });
    pushToRemote(productsPayload(products));
    return { ok: true };
  },

  updateSettings(settings: Settings): Result {
    const error = validateSettings(settings);
    if (error) return { ok: false, error };
    const clean = normalizeSettings(settings);
    const state = read();
    write({ ...state, settings: clean });
    pushToRemote(settingsPayload(clean, state.exchangeRate, state.control));
    return { ok: true };
  },

  /** Today's import-currency rate; 0 clears it. */
  setExchangeRate(exchangeRate: number): Result {
    const error = validateExchangeRate(exchangeRate);
    if (error) return { ok: false, error };
    const state = read();
    if (state.exchangeRate === exchangeRate) return { ok: true };
    const control = {
      ...state.control,
      audit: recordRateChange(state.control.audit, {
        at: new Date().toISOString(),
        from: state.exchangeRate,
        to: exchangeRate,
        by: "cashier",
      }),
    };
    write({ ...state, exchangeRate, control });
    pushToRemote(settingsPayload(state.settings, exchangeRate, control));
    return { ok: true };
  },

  addQuickSale(name: string, price: number): Result {
    const result = addQuickSale(read(), { id: `quick-${crypto.randomUUID()}`, name, price });
    if (!result.ok) return result;
    write(result.state);
    return { ok: true };
  },

  addToCart(productId: string): Result {
    const result = addToCart(read(), productId);
    if (!result.ok) return result;
    write(result.state);
    return { ok: true };
  },

  setCartQuantity(productId: string, quantity: number): Result {
    const result = setCartQuantity(read(), productId, quantity);
    if (!result.ok) return result;
    write(result.state);
    return { ok: true };
  },

  clearCart(): void {
    write({ ...read(), cart: [] });
  },

  checkout(paymentMethod: PaymentMethod): Result<{ sale: Sale }> {
    const result = completeSale(read(), paymentMethod, {
      id: crypto.randomUUID(),
      now: new Date().toISOString(),
    });
    if (!result.ok) return result;
    write(result.state);
    pushToRemote(
      salePayload(result.sale, result.state.exchangeRate),
      productsPayload(result.state.products),
    );
    return { ok: true, sale: result.sale };
  },
};
