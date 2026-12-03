import { describe, expect, it } from "vitest";

import {
  EMPTY_STATE,
  addQuickSale,
  addToCart,
  completeSale,
  finalPrice,
  generateBarcode,
  normalizeSettings,
  searchSales,
  summarizeProductSales,
  summarizeSales,
  validateProduct,
  validateSettings,
} from "@/lib/pos/logic";
import type { PosState, Product } from "@/lib/pos/types";

const phone: Product = {
  id: "p1",
  barcode: "123456",
  name: "هاتف",
  serial: "356938035643809",
  price: 1000,
  currency: "local",
  stock: 2,
  lowStockThreshold: null,
  notes: "",
  createdAt: "2026-01-01T00:00:00.000Z",
};
const cable: Product = {
  ...phone,
  id: "p2",
  barcode: "654321",
  name: "كيبل",
  serial: "",
  price: 50,
  stock: 10,
};
const base: PosState = { ...EMPTY_STATE, products: [phone, cable] };
const meta = { id: "s1", now: "2026-01-02T00:00:00.000Z" };

function add(state: PosState, id: string): PosState {
  const result = addToCart(state, id);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

describe("barcode", () => {
  it("is 6 digits and never repeats an existing one", () => {
    const sequence = [0.0, 0.0, 0.5];
    const code = generateBarcode(["100000"], () => sequence.shift() ?? 0.9);
    expect(code).toMatch(/^\d{6}$/);
    expect(code).toBe("550000");
  });

  it("rejects a barcode already used by another product", () => {
    const input = {
      name: "جديد",
      barcode: "123456",
      serial: "",
      price: 5,
      currency: "import" as const,
      stock: 1,
      lowStockThreshold: null,
      notes: "",
    };
    expect(validateProduct(input, [phone])).not.toBeNull();
    expect(validateProduct(input, [phone], "p1")).toBeNull();
  });
});

describe("cart", () => {
  it("does not allow more than the available stock", () => {
    const full = add(add(base, "p1"), "p1");
    expect(addToCart(full, "p1").ok).toBe(false);
  });
});

describe("daily exchange rate", () => {
  const charger: Product = {
    ...cable,
    id: "p3",
    barcode: "777777",
    price: 100,
    currency: "import",
  };

  it("multiplies an import-currency price by today's rate and leaves a local price as it is", () => {
    expect(finalPrice(charger, 700)).toBe(70000);
    expect(finalPrice(phone, 700)).toBe(1000);
  });

  it("sells a dirham product at its converted pound price", () => {
    const state = add({ ...base, products: [phone, charger], exchangeRate: 700 }, "p3");
    const result = completeSale(add(state, "p3"), "cash", meta);
    if (!result.ok) throw new Error(result.error);
    expect(result.sale.lines[0]).toMatchObject({ price: 70000, quantity: 2 });
    expect(result.sale.total).toBe(140000);
    expect(result.state.exchangeRate).toBe(700);
  });

  it("does not sell a dirham product while no rate is entered", () => {
    const noRate = { ...base, products: [charger] };
    expect(finalPrice(charger, 0)).toBeNull();
    expect(addToCart(noRate, "p3").ok).toBe(false);
    const stale = { ...noRate, cart: [{ productId: "p3", quantity: 1 }] };
    expect(completeSale(stale, "cash", meta).ok).toBe(false);
  });
});

describe("completing a sale", () => {
  it("deducts stock, records the sale and empties the cart", () => {
    const state = add(add(add(base, "p1"), "p1"), "p2");
    const result = completeSale(state, "bankak", meta);
    if (!result.ok) throw new Error(result.error);

    expect(result.state.products.map((p) => p.stock)).toEqual([0, 9]);
    expect(result.state.cart).toEqual([]);
    expect(result.state.sales).toHaveLength(1);
    expect(result.sale).toMatchObject({ number: 1, total: 2050, paymentMethod: "bankak" });
    // The serial / IMEI travels with the item onto the sale (and so the receipt).
    expect(result.sale.lines.map((l) => l.serial)).toEqual(["356938035643809", ""]);
  });

  it("sells a quick-sale item without deducting any product stock", () => {
    const quick = addQuickSale(base, { id: "quick-1", name: "خدمة تركيب", price: 300 });
    if (!quick.ok) throw new Error(quick.error);
    const result = completeSale(quick.state, "cash", meta);
    if (!result.ok) throw new Error(result.error);
    expect(result.sale.total).toBe(300);
    expect(result.sale.lines[0]).toMatchObject({ name: "خدمة تركيب", quickSale: true });
    expect(result.state.products.map((product) => product.stock)).toEqual([2, 10]);
  });

  it("refuses an empty cart", () => {
    expect(completeSale(base, "cash", meta).ok).toBe(false);
  });

  it("refuses when stock dropped below the cart quantity", () => {
    const state = add(add(base, "p1"), "p1");
    const shrunk = { ...state, products: [{ ...phone, stock: 1 }, cable] };
    expect(completeSale(shrunk, "cash", meta).ok).toBe(false);
  });
});

describe("sales log", () => {
  const sale = (
    number: number,
    createdAt: string,
    total: number,
    paymentMethod: "cash" | "bankak",
    serial = "",
  ) => ({
    id: `s${number}`,
    number,
    createdAt,
    total,
    paymentMethod,
    lines: [
      { productId: "p1", barcode: "123456", name: "هاتف", serial, price: total, quantity: 1 },
    ],
  });
  const sales = [
    sale(1, "2026-12-01T08:00:00", 1000, "cash", "356938035643809"),
    sale(2, "2026-12-01T15:30:00", 400, "bankak"),
    sale(3, "2026-12-01T23:59:00", 250, "cash"),
    sale(12, "2026-11-30T20:00:00", 9000, "cash", "WARRANTY-77"),
  ];

  it("finds a sale by its receipt number or by the serial / warranty code of an item", () => {
    expect(searchSales(sales, "1").map((s) => s.number)).toEqual([1]);
    expect(searchSales(sales, "warranty").map((s) => s.number)).toEqual([12]);
    expect(searchSales(sales, "35693").map((s) => s.number)).toEqual([1]);
    expect(searchSales(sales, "")).toHaveLength(4);
  });

  it("ignores the serial when that field is switched off", () => {
    expect(searchSales(sales, "warranty", false)).toEqual([]);
  });

  it("totals today's cash, bank transfer and overall sales, leaving other days out", () => {
    const summary = summarizeSales(
      sales,
      new Date("2026-12-01T00:00:00"),
      new Date("2026-12-02T00:00:00"),
    );
    expect(summary).toEqual({ cash: 1250, bankak: 400, total: 1650, count: 3 });
  });

  it("details each product sold today with quantity, cash, bank transfer and total", () => {
    const detailedSales = [
      sales[0]!,
      {
        ...sales[1]!,
        lines: [
          { productId: "p2", barcode: "654321", name: "كيبل", serial: "", price: 200, quantity: 2 },
        ],
      },
      sales[2]!,
      sales[3]!,
    ];
    expect(
      summarizeProductSales(
        detailedSales,
        new Date("2026-12-01T00:00:00"),
        new Date("2026-12-02T00:00:00"),
      ),
    ).toEqual([
      { productId: "p1", name: "هاتف", quantity: 2, cash: 1250, bankak: 0, total: 1250 },
      { productId: "p2", name: "كيبل", quantity: 2, cash: 0, bankak: 400, total: 400 },
    ]);
  });
});

describe("store settings", () => {
  it("starts with Sudanese pound as local currency and AED / USD as import currencies", () => {
    const settings = normalizeSettings(undefined);
    expect(settings.localCurrency).toEqual({ name: "جنيه سوداني", symbol: "ج.س" });
    expect(settings.importCurrencies.map((c) => c.symbol)).toEqual(["AED", "USD"]);
    expect(settings.extraField.enabled).toBe(true);
  });

  it("refuses an empty store name and an import currency that is not in the list", () => {
    const settings = normalizeSettings(undefined);
    expect(validateSettings(settings)).toBeNull();
    expect(validateSettings({ ...settings, storeName: "  " })).not.toBeNull();
    expect(validateSettings({ ...settings, importCurrencySymbol: "SAR" })).not.toBeNull();
  });
});
