import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/pos/config";
import { EMPTY_STATE } from "@/lib/pos/logic";
import { decodeRemote, productsPayload, salePayload, settingsPayload } from "@/lib/pos/remote";
import type { PosState, Product, Sale } from "@/lib/pos/types";

const product: Product = {
  id: "p1",
  name: "هاتف",
  barcode: "123456",
  serial: "IMEI-77",
  price: 100,
  currency: "import",
  stock: 3,
  lowStockThreshold: null,
  notes: "",
  createdAt: "2026-12-01T00:00:00Z",
};
const sale: Sale = {
  id: "s1",
  number: 1,
  createdAt: "2026-12-01T08:00:00Z",
  total: 70000,
  paymentMethod: "bankak",
  exchangeRate: 700,
  lines: [
    {
      productId: "p1",
      barcode: "123456",
      name: "هاتف",
      serial: "IMEI-77",
      price: 70000,
      quantity: 1,
    },
  ],
};
const backup: PosState = { ...EMPTY_STATE, products: [product], sales: [sale], exchangeRate: 700 };

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockFetch() {
  const fetchMock = vi.fn(
    async (_url: unknown, init?: RequestInit) =>
      new Response(
        JSON.stringify(
          init?.method === "POST" ? { success: true } : { products: [], sales: [], settings: null },
        ),
        { status: 200 },
      ),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("Sheets contract", () => {
  it("maps actual spreadsheet headers and restores Quantity and stable product identity", () => {
    const result = decodeRemote(
      {
        products: [
          {
            Barcode: 123456,
            Product_Name: "هاتف",
            Serial_Code: "IMEI-77",
            Currency: "import",
            Price: 100,
            Quantity: 2,
            Notes: "",
          },
        ],
        sales: [
          {
            Receipt_ID: "1",
            Date: sale.createdAt,
            Items_Summary: "هاتف × 1",
            Serial_Codes: "IMEI-77",
            Total_Local: 70000,
            Payment_Method: "bankak",
            Exchange_Rate: 700,
          },
        ],
        settings: {
          Store_Name: "متجر محمد",
          Primary_Color: "#1e3160",
          Local_Currency: "جنيه سوداني",
          Local_Symbol: "ج.س",
          Foreign_Currency: "الدرهم الإماراتي",
          Foreign_Symbol: "AED",
          Exchange_Rate: 800,
          Serial_Label: "ضمان",
          Show_Serial: false,
        },
      },
      backup,
    );
    expect(result.products[0]).toMatchObject({ id: "p1", stock: 2, serial: "IMEI-77", price: 100 });
    expect(result.sales[0]).toMatchObject({ total: 70000, receiptId: "1" });
    expect(result.exchangeRate).toBe(800);
    expect(result.settings).toMatchObject({
      storeName: "متجر محمد",
      extraField: { enabled: false, label: "ضمان" },
    });
  });
  it("sends quantity as required by the deployed script", () => {
    expect(productsPayload([product]).products[0]).toMatchObject({
      quantity: 3,
      stock: 3,
      serial: "IMEI-77",
    });
  });
  it("loads products, compact sales and flat settings and preserves original sale lines", () => {
    const settings = settingsPayload(
      {
        ...DEFAULT_SETTINGS,
        storeName: "متجر محمد",
        extraField: { enabled: false, label: "كود الضمان" },
      },
      800,
    ).settings;
    const result = decodeRemote(
      { products: [{ ...product, stock: 2 }], sales: [salePayload(sale, 900).sale], settings },
      backup,
    );
    expect(result.products[0]?.stock).toBe(2);
    expect(result.sales[0]?.lines).toEqual(sale.lines);
    expect(result.sales[0]?.total).toBe(70000);
    expect(result.settings.storeName).toBe("متجر محمد");
    expect(result.settings.extraField).toEqual({ enabled: false, label: "كود الضمان" });
    expect(result.exchangeRate).toBe(800);
  });
  it("does not fabricate unit prices from a compact sale imported on another device", () => {
    const result = decodeRemote(
      { products: [], sales: [salePayload(sale, 700).sale], settings: null },
      EMPTY_STATE,
    );
    expect(result.sales[0]?.lines[0]).toMatchObject({
      name: "هاتف × 1",
      serial: "IMEI-77",
      price: 70000,
      quantity: 1,
    });
    expect(result.sales[0]?.summaryOnly).toBe(true);
    const cached = decodeRemote(
      { products: [], sales: [salePayload(sale, 700).sale], settings: null },
      backup,
    );
    expect(cached.sales[0]?.summaryOnly).toBe(false);
  });
  it("sends the exact addSale fields and the rate at the moment of sale", () => {
    expect(salePayload(sale, 900)).toEqual({
      action: "addSale",
      sale: {
        receiptId: "1",
        date: "2026-12-01T08:00:00Z",
        itemsSummary: "هاتف × 1",
        serialCodes: "IMEI-77",
        totalLocal: 70000,
        paymentMethod: "bankak",
        exchangeRate: 700,
      },
    });
  });
  it("sends flat saveSettings with concrete colors and both currencies", () => {
    expect(settingsPayload(DEFAULT_SETTINGS, 700)).toEqual({
      action: "saveSettings",
      settings: {
        storeName: "النخبة للهواتف",
        primaryColor: "#1e3160",
        bgColor: "#f7f9fc",
        textColor: "#172240",
        localCurrency: "جنيه سوداني",
        localSymbol: "ج.س",
        foreignCurrency: "الدرهم الإماراتي",
        foreignSymbol: "AED",
        exchangeRate: 700,
        serialLabel: "السيريال نمبر / IMEI",
        showSerial: true,
        scannerEnabled: false,
        whatsappEnabled: false,
        quickSaleEnabled: false,
        receiptLogo: null,
        storePhone: "",
        storeAddress: "",
        receiptFooter: "شكراً لتسوقكم معنا",
        receiptPaperSize: "58mm",
        ownerPin: "0000",
        remoteLock: false,
        ownerMessage: "",
        auditLog: "[]",
      },
    });
  });
  it("accepts numeric spreadsheet names and notes as text", () => {
    const result = decodeRemote(
      {
        products: [
          {
            Barcode: 123456,
            Product_Name: 10245,
            Currency: "local",
            Price: 100,
            Quantity: 2,
            Notes: 5040,
          },
        ],
        sales: [],
        settings: null,
      },
      backup,
    );
    expect(result.products[0]).toMatchObject({ name: "10245", notes: "5040" });
  });
  it("rejects invalid remote data instead of erasing the local backup", () => {
    expect(() =>
      decodeRemote({ products: [{ ...product, stock: -1 }], sales: [], settings: null }, backup),
    ).toThrow();
  });
});

describe("Sheets transport and local backup", () => {
  it("uses the activated device's store URL for Sheets requests", async () => {
    localStorage.setItem(
      "pos-store-script-url-v1",
      "https://script.google.com/macros/s/activated-store/exec",
    );
    const fetchMock = mockFetch();
    const sync = await import("@/lib/pos/sync");

    await sync.initializeRemote(
      () => backup,
      () => {},
    );

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://script.google.com/macros/s/activated-store/exec",
    );
  });
  it("GETs on initialization and applies the returned state", async () => {
    const fetchMock = mockFetch();
    const sync = await import("@/lib/pos/sync");
    const apply = vi.fn();
    await sync.initializeRemote(() => backup, apply);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("GET");
    expect(apply.mock.calls[0]?.[0].products).toEqual([]);
    expect(sync.getSyncStatus()).toBe("synced");
  });
  it("keeps local state when GET fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const sync = await import("@/lib/pos/sync");
    const apply = vi.fn();
    await sync.initializeRemote(() => backup, apply);
    expect(apply).not.toHaveBeenCalled();
    expect(sync.getSyncStatus()).toBe("offline");
  });
  it("keeps pending products across reload and sends text/plain POST after GET", async () => {
    localStorage.setItem(
      "pos-sheets-outbox-v1",
      JSON.stringify([{ action: "syncProducts", products: [product] }]),
    );
    const fetchMock = mockFetch();
    const sync = await import("@/lib/pos/sync");
    const apply = vi.fn();
    await sync.initializeRemote(() => backup, apply);
    expect(apply.mock.calls[0]?.[0].products).toEqual([product]);
    const post = fetchMock.mock.calls[1]?.[1];
    expect(post?.headers).toEqual({ "Content-Type": "text/plain;charset=utf-8" });
    expect(JSON.parse(String(post?.body))).toEqual({ action: "syncProducts", products: [product] });
    expect(JSON.parse(localStorage.getItem("pos-sheets-outbox-v1") ?? "null")).toEqual([]);
  });
  it("queues failed changes durably instead of reporting success", async () => {
    mockFetch();
    const sync = await import("@/lib/pos/sync");
    await sync.initializeRemote(
      () => backup,
      () => {},
    );
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.spyOn(console, "error").mockImplementation(() => {});
    sync.pushToRemote({ action: "syncProducts", products: [product] });
    await sync.flushRemote();
    expect(sync.getSyncStatus()).toBe("offline");
    expect(JSON.parse(localStorage.getItem("pos-sheets-outbox-v1") ?? "[]")).toHaveLength(1);
  });
  it("does not overwrite a product added while GET was in flight", async () => {
    let resolve: ((r: Response) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<Response>((r) => {
              resolve = r;
            }),
        )
        .mockResolvedValue(new Response('{"success":true}')),
    );
    const sync = await import("@/lib/pos/sync");
    let state = EMPTY_STATE;
    const loading = sync.initializeRemote(
      () => state,
      (next) => {
        state = next;
      },
    );
    state = backup;
    sync.pushToRemote({ action: "syncProducts", products: [product] });
    resolve?.(new Response('{"products":[],"sales":[],"settings":null}'));
    await loading;
    expect(state.products).toEqual([product]);
  });
  it("posts full arrays on add/edit/delete and keeps previous sales when deleting", async () => {
    const fetchMock = mockFetch();
    const store = await import("@/lib/pos/store");
    await store.initializePosSync();
    const added = store.posActions.addProduct({ ...product });
    if (!added.ok) throw new Error(added.error);
    await (await import("@/lib/pos/sync")).flushRemote();
    expect(store.posActions.updateProduct(added.product.id, { price: 200, stock: 4 }).ok).toBe(
      true,
    );
    await (await import("@/lib/pos/sync")).flushRemote();
    store.posActions.setExchangeRate(700);
    await (await import("@/lib/pos/sync")).flushRemote();
    store.posActions.addToCart(added.product.id);
    store.posActions.checkout("cash");
    await (await import("@/lib/pos/sync")).flushRemote();
    expect(store.posActions.deleteProduct(added.product.id).ok).toBe(true);
    await (await import("@/lib/pos/sync")).flushRemote();
    const posts = fetchMock.mock.calls
      .filter((c) => c[1]?.method === "POST")
      .map((c) => JSON.parse(String(c[1]?.body)));
    expect(posts.map((p) => p.action)).toEqual([
      "syncProducts",
      "syncProducts",
      "saveSettings",
      "addSale",
      "syncProducts",
      "syncProducts",
    ]);
    expect(posts[1].products[0]).toMatchObject({ price: 200, stock: 4, quantity: 4 });
    expect(posts[3].sale).toMatchObject({
      totalLocal: 140000,
      exchangeRate: 700,
      paymentMethod: "cash",
    });
    expect(posts[4].products[0].stock).toBe(3);
    expect(posts[5].products).toEqual([]);
    expect(store.getPosState().sales).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem("pos-data-v1") ?? "{}").products).toEqual([]);
  });
});
