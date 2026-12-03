// Pure rules of the POS: no storage, no browser APIs, so they can be tested and reused
// unchanged when the data moves to a remote backend.
import { DEFAULT_SETTINGS } from "./config";
import type {
  AuditEntry,
  CartItem,
  Currency,
  OwnerControl,
  PaymentMethod,
  PosState,
  Product,
  ProductInput,
  Result,
  Sale,
  SaleLine,
  Settings,
} from "./types";

export const EMPTY_STATE: PosState = {
  products: [],
  sales: [],
  cart: [],
  exchangeRate: 0,
  settings: DEFAULT_SETTINGS,
  control: { locked: false, message: null, audit: [] },
};

export const RATE_MISSING_ERROR = "أدخل سعر الصرف اليوم في الشريط العلوي أولاً";

/**
 * Final selling price in the local currency: import-currency prices are multiplied by
 * today's rate, local prices are used as they are. Null when there is no rate to convert with.
 */
export function finalPrice(
  product: Pick<Product, "price" | "currency">,
  exchangeRate: number,
): number | null {
  if (product.currency === "local") return product.price;
  if (!(exchangeRate > 0)) return null;
  return Math.round(product.price * exchangeRate * 100) / 100;
}

export function validateExchangeRate(rate: number): string | null {
  return Number.isFinite(rate) && rate >= 0 ? null : "أدخل سعر صرف صحيحاً";
}

export function generateBarcode(
  existing: Iterable<string>,
  random: () => number = Math.random,
): string {
  const taken = new Set(existing);
  for (;;) {
    const code = String(100000 + Math.floor(random() * 900000));
    if (!taken.has(code)) return code;
  }
}

export function validateProduct(
  input: ProductInput,
  products: Product[],
  ignoreId?: string,
): string | null {
  if (!input.name.trim()) return "اكتب اسم المنتج";
  if (!/^\d{4,14}$/.test(input.barcode))
    return "رقم الباركود يجب أن يكون أرقاماً فقط (من 4 إلى 14 رقماً)";
  if (products.some((p) => p.barcode === input.barcode && p.id !== ignoreId))
    return "رقم الباركود مستخدم لمنتج آخر";
  if (!Number.isFinite(input.price) || input.price <= 0) return "أدخل سعر بيع صحيحاً";
  if (input.currency !== "import" && input.currency !== "local") return "اختر عملة المنتج";
  if (!Number.isInteger(input.stock) || input.stock < 0) return "أدخل كمية صحيحة";
  if (
    input.lowStockThreshold !== null &&
    (!Number.isInteger(input.lowStockThreshold) || input.lowStockThreshold < 0)
  )
    return "أدخل حد تنبيه صحيحاً أو اتركه فارغاً";
  return null;
}

export function searchProducts(products: Product[], query: string, searchSerial = true): Product[] {
  const q = query.trim().toLowerCase();
  if (!q) return products;
  return products.filter(
    (p) =>
      p.barcode.includes(q) ||
      p.name.toLowerCase().includes(q) ||
      (searchSerial && p.serial.toLowerCase().includes(q)),
  );
}

export function addToCart(state: PosState, productId: string): Result<{ state: PosState }> {
  const current = state.cart.find((item) => item.productId === productId)?.quantity ?? 0;
  return setCartQuantity(state, productId, current + 1);
}

export function setCartQuantity(
  state: PosState,
  productId: string,
  quantity: number,
): Result<{ state: PosState }> {
  const existingItem = state.cart.find((item) => item.productId === productId);
  const product = state.products.find((p) => p.id === productId);
  if (!product && !existingItem?.quickSale) return { ok: false, error: "المنتج غير موجود" };
  if (!Number.isInteger(quantity)) return { ok: false, error: "أدخل كمية صحيحة" };
  if (quantity <= 0) {
    return {
      ok: true,
      state: { ...state, cart: state.cart.filter((i) => i.productId !== productId) },
    };
  }
  if (product) {
    if (finalPrice(product, state.exchangeRate) === null)
      return { ok: false, error: RATE_MISSING_ERROR };
    if (product.stock === 0) return { ok: false, error: `"${product.name}" غير متوفر في المخزون` };
    if (quantity > product.stock)
      return { ok: false, error: `المتوفر من "${product.name}" هو ${product.stock} فقط` };
  }

  const exists = state.cart.some((i) => i.productId === productId);
  const cart: CartItem[] = exists
    ? state.cart.map((i) => (i.productId === productId ? { ...i, quantity } : i))
    : [...state.cart, { productId, quantity }];
  return { ok: true, state: { ...state, cart } };
}

export function addQuickSale(
  state: PosState,
  input: { id: string; name: string; price: number },
): Result<{ state: PosState }> {
  const name = input.name.trim();
  if (!name) return { ok: false, error: "اكتب اسم الصنف" };
  if (!Number.isFinite(input.price) || input.price <= 0)
    return { ok: false, error: "أدخل سعراً صحيحاً للصنف" };
  return {
    ok: true,
    state: {
      ...state,
      cart: [
        ...state.cart,
        { productId: input.id, quantity: 1, quickSale: { name, price: input.price } },
      ],
    },
  };
}

export function cartLines(state: PosState): SaleLine[] {
  const lines: SaleLine[] = [];
  for (const item of state.cart) {
    if (item.quickSale) {
      lines.push({
        productId: item.productId,
        barcode: "",
        name: item.quickSale.name,
        serial: "",
        price: item.quickSale.price,
        quantity: item.quantity,
        quickSale: true,
      });
      continue;
    }
    const product = state.products.find((p) => p.id === item.productId);
    if (!product) continue;
    lines.push({
      productId: product.id,
      barcode: product.barcode,
      name: product.name,
      serial: product.serial,
      price: finalPrice(product, state.exchangeRate) ?? 0,
      quantity: item.quantity,
    });
  }
  return lines;
}

export function linesTotal(lines: SaleLine[]): number {
  return lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
}

export function completeSale(
  state: PosState,
  paymentMethod: PaymentMethod,
  meta: { id: string; now: string },
): Result<{ state: PosState; sale: Sale }> {
  const lines = cartLines(state);
  if (lines.length === 0) return { ok: false, error: "السلة فارغة" };

  for (const line of lines) {
    const product = state.products.find((p) => p.id === line.productId);
    if (!product) {
      if (line.quickSale) continue;
      return { ok: false, error: `المنتج "${line.name}" غير موجود` };
    }
    if (finalPrice(product, state.exchangeRate) === null)
      return { ok: false, error: RATE_MISSING_ERROR };
    if (line.quantity > product.stock)
      return { ok: false, error: `المتوفر من "${line.name}" هو ${product.stock} فقط` };
  }

  const sale: Sale = {
    id: meta.id,
    exchangeRate: state.exchangeRate,
    number: state.sales.reduce((max, s) => Math.max(max, s.number), 0) + 1,
    createdAt: meta.now,
    lines,
    total: linesTotal(lines),
    paymentMethod,
  };
  const products = state.products.map((p) => {
    const sold = lines.find((l) => l.productId === p.id)?.quantity ?? 0;
    return sold ? { ...p, stock: p.stock - sold } : p;
  });
  return { ok: true, sale, state: { ...state, products, sales: [...state.sales, sale], cart: [] } };
}

export function lowStockProducts(products: Product[]): Product[] {
  return products.filter(
    (product) => product.lowStockThreshold !== null && product.stock <= product.lowStockThreshold,
  );
}

/** Sudanese local numbers lose their leading zero and gain the 249 country code. */
export function normalizeWhatsappPhone(value: string): string | null {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = `249${digits.slice(1)}`;
  return /^[1-9]\d{8,14}$/.test(digits) ? digits : null;
}

/** Sales whose receipt number is the query, or with an item whose extra field contains it. */
export function searchSales(sales: Sale[], query: string, searchSerial = true): Sale[] {
  const q = query.trim().toLowerCase();
  if (!q) return sales;
  return sales.filter(
    (sale) =>
      String(sale.receiptId ?? sale.number).toLowerCase() === q ||
      (searchSerial && sale.lines.some((line) => line.serial.toLowerCase().includes(q))),
  );
}

/** Totals per payment method for sales made from `from` (inclusive) up to `to` (exclusive). */
export function summarizeSales(
  sales: Sale[],
  from: Date,
  to: Date,
): { cash: number; bankak: number; total: number; count: number } {
  const summary = { cash: 0, bankak: 0, total: 0, count: 0 };
  for (const sale of sales) {
    const time = Date.parse(sale.createdAt);
    if (time < from.getTime() || time >= to.getTime()) continue;
    summary[sale.paymentMethod] += sale.total;
    summary.total += sale.total;
    summary.count += 1;
  }
  return summary;
}

export type ProductSalesSummary = {
  productId: string;
  name: string;
  quantity: number;
  cash: number;
  bankak: number;
  total: number;
};

/** Per-product quantities and values for one day, with cash and bank transfer kept separate. */
export function summarizeProductSales(sales: Sale[], from: Date, to: Date): ProductSalesSummary[] {
  const products = new Map<string, ProductSalesSummary>();
  for (const sale of sales) {
    const time = Date.parse(sale.createdAt);
    if (time < from.getTime() || time >= to.getTime()) continue;
    for (const line of sale.lines) {
      const amount = line.price * line.quantity;
      const current = products.get(line.productId) ?? {
        productId: line.productId,
        name: line.name,
        quantity: 0,
        cash: 0,
        bankak: 0,
        total: 0,
      };
      current.quantity += line.quantity;
      current[sale.paymentMethod] += amount;
      current.total += amount;
      products.set(line.productId, current);
    }
  }
  return [...products.values()].sort((a, b) => b.total - a.total);
}

/** The currency today's exchange rate is entered for. */
export function importCurrency(settings: Settings): Currency {
  return (
    settings.importCurrencies.find((c) => c.symbol === settings.importCurrencySymbol) ??
    settings.importCurrencies[0] ?? { name: "", symbol: settings.importCurrencySymbol }
  );
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function cleanText(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function cleanColor(value: unknown): string | null {
  return typeof value === "string" && HEX_COLOR.test(value) ? value.toLowerCase() : null;
}

function cleanLogo(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 750_000) return null;
  if (/^data:image\/(png|jpeg|webp|svg\+xml);base64,[a-z0-9+/=]+$/i.test(trimmed)) return trimmed;
  if (/^https:\/\/[^\s]+$/i.test(trimmed)) return trimmed;
  return null;
}

function cleanCurrency(value: unknown): Currency | null {
  if (!isRecord(value)) return null;
  const name = cleanText(value["name"]);
  const symbol = cleanText(value["symbol"]);
  return name && symbol ? { name, symbol } : null;
}

const OWNER_PIN = /^\d{4,8}$/;

/** A sheet cell turns "0000" into the number 0, so short digit runs get their zeros back. */
export function cleanOwnerPin(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const digits = String(value).trim();
  return /^\d{1,8}$/.test(digits) ? digits.padStart(4, "0") : null;
}

function parsed(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

/** Reads the owner's lock, message and rate log from local storage or from sheet cells. */
export function normalizeControl(raw: unknown): OwnerControl {
  if (!isRecord(raw)) return EMPTY_STATE.control;
  const lock = raw["locked"];
  const message = parsed(raw["message"]);
  const audit = parsed(raw["audit"]);
  return {
    locked: lock === true || ["true", "locked"].includes(String(lock).toLowerCase()),
    message:
      isRecord(message) &&
      typeof message["id"] === "string" &&
      typeof message["text"] === "string" &&
      message["text"].trim() !== "" &&
      typeof message["sentAt"] === "string"
        ? { id: message["id"], text: message["text"], sentAt: message["sentAt"] }
        : null,
    audit: (Array.isArray(audit) ? (audit as unknown[]) : []).flatMap((entry): AuditEntry[] =>
      isRecord(entry) &&
      typeof entry["at"] === "string" &&
      typeof entry["from"] === "number" &&
      typeof entry["to"] === "number" &&
      (entry["by"] === "cashier" || entry["by"] === "owner")
        ? [{ at: entry["at"], from: entry["from"], to: entry["to"], by: entry["by"] }]
        : [],
    ),
  };
}

const AUDIT_LIMIT = 50;
const AUDIT_MERGE_MS = 60_000;

/**
 * Logs a rate change. The rate is saved on every keystroke, so changes by the same person
 * within a minute collapse into one entry; the log keeps the latest 50.
 */
export function recordRateChange(audit: AuditEntry[], change: AuditEntry): AuditEntry[] {
  const last = audit[audit.length - 1];
  if (
    last &&
    last.by === change.by &&
    Date.parse(change.at) - Date.parse(last.at) < AUDIT_MERGE_MS
  ) {
    const rest = audit.slice(0, -1);
    return last.from === change.to ? rest : [...rest, { ...last, to: change.to, at: change.at }];
  }
  if (change.from === change.to) return audit;
  return [...audit, change].slice(-AUDIT_LIMIT);
}

/** Fills anything missing or malformed in saved settings with the defaults. */
export function normalizeSettings(raw: unknown): Settings {
  const defaults = DEFAULT_SETTINGS;
  if (!isRecord(raw)) return defaults;
  const colors = isRecord(raw["colors"]) ? raw["colors"] : {};
  const extra = isRecord(raw["extraField"]) ? raw["extraField"] : {};
  const receipt = isRecord(raw["receipt"]) ? raw["receipt"] : {};
  const paperSize = receipt["paperSize"];
  const listed = (
    Array.isArray(raw["importCurrencies"]) ? (raw["importCurrencies"] as unknown[]) : []
  )
    .map(cleanCurrency)
    .filter((c): c is Currency => c !== null);
  const importCurrencies = listed.length > 0 ? listed : defaults.importCurrencies;
  const selected = cleanText(raw["importCurrencySymbol"]);
  return {
    storeName: cleanText(raw["storeName"], defaults.storeName),
    colors: {
      primary: cleanColor(colors["primary"]),
      background: cleanColor(colors["background"]),
      text: cleanColor(colors["text"]),
    },
    localCurrency: cleanCurrency(raw["localCurrency"]) ?? defaults.localCurrency,
    importCurrencies,
    importCurrencySymbol: importCurrencies.some((c) => c.symbol === selected)
      ? selected
      : (importCurrencies[0]?.symbol ?? defaults.importCurrencySymbol),
    extraField: {
      enabled: extra["enabled"] !== false,
      label: cleanText(extra["label"], defaults.extraField.label),
    },
    scannerEnabled: raw["scannerEnabled"] === true,
    whatsappEnabled: raw["whatsappEnabled"] === true,
    quickSaleEnabled: raw["quickSaleEnabled"] === true,
    showHeaderLogo: raw["showHeaderLogo"] !== false,
    storeLogo: cleanLogo(raw["storeLogo"] ?? raw["Store_Logo"]),
    licenseKey: cleanText(raw["licenseKey"] ?? raw["License_Key"]),
    receipt: {
      logo: cleanLogo(receipt["logo"]),
      phone: cleanText(receipt["phone"]),
      address: cleanText(receipt["address"]),
      footer: cleanText(receipt["footer"], defaults.receipt.footer),
      paperSize:
        paperSize === "80mm" || paperSize === "A4" || paperSize === "58mm"
          ? paperSize
          : defaults.receipt.paperSize,
    },
    ownerPin: cleanOwnerPin(raw["ownerPin"]) ?? defaults.ownerPin,
  };
}

export function validateSettings(settings: Settings): string | null {
  if (!settings.storeName.trim()) return "اكتب اسم المتجر";
  if (!settings.localCurrency.name.trim() || !settings.localCurrency.symbol.trim())
    return "اكتب اسم العملة المحلية ورمزها";
  const symbols = settings.importCurrencies.map((c) => c.symbol.trim());
  if (settings.importCurrencies.some((c) => !c.name.trim() || !c.symbol.trim()))
    return "اكتب اسم عملة الاستيراد ورمزها";
  if (new Set(symbols).size !== symbols.length) return "رمز عملة الاستيراد مكرر";
  if (!symbols.includes(settings.importCurrencySymbol)) return "اختر عملة الاستيراد";
  if (!settings.extraField.label.trim()) return "اكتب اسم الحقل الإضافي";
  if (!OWNER_PIN.test(settings.ownerPin)) return "رمز دخول المالك يجب أن يكون من 4 إلى 8 أرقام";
  if (!settings.receipt.footer.trim()) return "اكتب الرسالة السفلية للفاتورة";
  if (!["58mm", "80mm", "A4"].includes(settings.receipt.paperSize)) return "اختر مقاس الفاتورة";
  if (settings.receipt.logo !== null && cleanLogo(settings.receipt.logo) === null)
    return "اختر صورة شعار صحيحة";
  for (const color of Object.values(settings.colors)) {
    if (color !== null && !HEX_COLOR.test(color)) return "اختر لوناً صحيحاً";
  }
  return null;
}
