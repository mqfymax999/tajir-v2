// Pure translation between the Sheets contract and the local POS model.
import { z } from "zod";
import { DEFAULT_COLORS } from "./config";
import {
  EMPTY_STATE,
  cleanOwnerPin,
  importCurrency,
  normalizeControl,
  normalizeSettings,
} from "./logic";
import type { OwnerControl, PosState, Sale, Settings } from "./types";

/** Appended to a quick-sale item in the sheet summary, which is all the owner screen sees. */
export const QUICK_SALE_MARK = "(بيع سريع)";

const productSchema = z.object({
  id: z.coerce.string().min(1),
  barcode: z.coerce.string().regex(/^\d{4,14}$/),
  name: z.coerce.string().min(1),
  serial: z.coerce.string().default(""),
  price: z.coerce.number().finite().positive(),
  stock: z.coerce.number().int().nonnegative(),
  lowStockThreshold: z.union([z.null(), z.coerce.number().int().nonnegative()]).default(null),
  currency: z
    .enum(["import", "local", "AED", "SDG"])
    .transform((v) => (v === "import" || v === "AED" ? ("import" as const) : ("local" as const))),
  notes: z.coerce.string().default(""),
  createdAt: z.string().default(""),
});
const lineSchema = z.object({
  productId: z.string(),
  barcode: z.string(),
  name: z.string(),
  serial: z.string().default(""),
  price: z.number().finite().nonnegative(),
  quantity: z.number().int().positive(),
  quickSale: z.boolean().optional(),
});
const localSaleSchema = z.object({
  id: z.string(),
  number: z.number().int().positive(),
  createdAt: z.string(),
  lines: z.array(lineSchema),
  total: z.number().finite().nonnegative(),
  paymentMethod: z.enum(["cash", "bankak"]),
  exchangeRate: z.number().optional(),
  receiptId: z.string().optional(),
  summaryOnly: z.boolean().optional(),
});
const sheetSaleSchema = z.object({
  receiptId: z.coerce.string().min(1),
  date: z.string(),
  itemsSummary: z.string(),
  serialCodes: z.coerce.string().default(""),
  totalLocal: z.coerce.number().finite().nonnegative(),
  paymentMethod: z.string(),
  exchangeRate: z.coerce.number().finite().nonnegative().default(0),
});
const responseSchema = z.object({
  products: z.array(z.unknown()),
  sales: z.array(z.unknown()),
  settings: z.record(z.string(), z.unknown()).nullable(),
});

// Apps Script GET exposes spreadsheet column headers (Barcode, Product_Name, etc.).
function fields(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [key.replace(/_/g, "").toLowerCase(), value]),
  );
}
function canonicalSettings(raw: Record<string, unknown>): Record<string, unknown> {
  const row = fields(raw);
  return Object.fromEntries(
    [
      "storeName",
      "primaryColor",
      "bgColor",
      "textColor",
      "localCurrency",
      "localSymbol",
      "foreignCurrency",
      "foreignSymbol",
      "exchangeRate",
      "serialLabel",
      "showSerial",
      "scannerEnabled",
      "whatsappEnabled",
      "quickSaleEnabled",
      "showHeaderLogo",
      "storeLogo",
      "licenseKey",
      "receiptLogo",
      "storePhone",
      "storeAddress",
      "receiptFooter",
      "receiptPaperSize",
      "ownerPin",
      "remoteLock",
      "ownerMessage",
      "auditLog",
    ].map((key) => [key, row[key.toLowerCase()]]),
  );
}

export function productsPayload(products: PosState["products"]) {
  // The script writes Quantity from `quantity`; `stock` remains our local model field.
  return {
    action: "syncProducts" as const,
    products: products.map((product) => ({ ...product, quantity: product.stock })),
  };
}

export function settingsPayload(
  settings: Settings,
  exchangeRate: number,
  control: OwnerControl = EMPTY_STATE.control,
) {
  const foreign = importCurrency(settings);
  return {
    action: "saveSettings" as const,
    settings: {
      storeName: settings.storeName,
      primaryColor: settings.colors.primary ?? DEFAULT_COLORS.primary,
      bgColor: settings.colors.background ?? DEFAULT_COLORS.background,
      textColor: settings.colors.text ?? DEFAULT_COLORS.text,
      localCurrency: settings.localCurrency.name,
      localSymbol: settings.localCurrency.symbol,
      foreignCurrency: foreign.name,
      foreignSymbol: foreign.symbol,
      exchangeRate,
      serialLabel: settings.extraField.label,
      showSerial: settings.extraField.enabled,
      scannerEnabled: settings.scannerEnabled,
      whatsappEnabled: settings.whatsappEnabled,
      quickSaleEnabled: settings.quickSaleEnabled,
      showHeaderLogo: settings.showHeaderLogo,
      storeLogo: settings.storeLogo,
      Store_Logo: settings.storeLogo,
      licenseKey: settings.licenseKey,
      License_Key: settings.licenseKey,
      receiptLogo: settings.receipt.logo,
      storePhone: settings.receipt.phone,
      storeAddress: settings.receipt.address,
      receiptFooter: settings.receipt.footer,
      receiptPaperSize: settings.receipt.paperSize,
      ownerPin: settings.ownerPin,
      remoteLock: control.locked,
      ownerMessage: control.message ? JSON.stringify(control.message) : "",
      auditLog: JSON.stringify(control.audit),
    },
  };
}

export function salePayload(sale: Sale, exchangeRate: number) {
  return {
    action: "addSale" as const,
    sale: {
      receiptId: sale.receiptId ?? String(sale.number),
      date: sale.createdAt,
      itemsSummary: sale.lines
        .map((l) => `${l.name} × ${l.quantity}${l.quickSale ? ` ${QUICK_SALE_MARK}` : ""}`)
       .join("، "),
      serialCodes: sale.lines
        .map((l) => l.serial)
        .filter(Boolean)
        .join("، "),
      totalLocal: sale.total,
      paymentMethod: sale.paymentMethod,
      exchangeRate: sale.exchangeRate ?? exchangeRate,
    },
  };
}

export type RemoteRequest =
  | { action: "syncProducts"; products: PosState["products"] }
  | ReturnType<typeof settingsPayload>
  | ReturnType<typeof salePayload>;

export function decodeRemote(raw: unknown, backup: PosState): PosState {
  const data = responseSchema.parse(raw);
  const products = data.products.map((rawProduct) => {
    const row = fields(rawProduct);
    const barcode = String(row["barcode"] ?? "");
    const cached = backup.products.find((p) => p.barcode === barcode);
    return productSchema.parse({
      id: row["id"] ?? cached?.id ?? `sheet-product-${barcode}`,
      barcode,
      name: row["name"] ?? row["productname"],
      serial: row["serial"] ?? row["serialcode"] ?? "",
      price: row["price"],
      stock: row["stock"] ?? row["quantity"],
      lowStockThreshold:
        row["lowstockthreshold"] === "" || row["lowstockthreshold"] === undefined
          ? (cached?.lowStockThreshold ?? null)
          : row["lowstockthreshold"],
      currency: row["currency"],
      notes: row["notes"] ?? "",
      createdAt: row["createdat"] ?? cached?.createdAt ?? "",
    });
  });
  const sales: Sale[] = data.sales.map((rawSale, index) => {
    const local = localSaleSchema.safeParse(rawSale);
    if (local.success) {
      const { exchangeRate, receiptId, summaryOnly, ...sale } = local.data;
      return {
        ...sale,
        lines: local.data.lines.map(({ quickSale, ...line }) => ({
          ...line,
          ...(quickSale === undefined ? {} : { quickSale }),
        })),
        ...(exchangeRate === undefined ? {} : { exchangeRate }),
        ...(receiptId === undefined ? {} : { receiptId }),
        ...(summaryOnly === undefined ? {} : { summaryOnly }),
      };
    }
    const values = fields(rawSale);
    const row = sheetSaleSchema.parse(
      Object.fromEntries(
        [
          "receiptId",
          "date",
          "itemsSummary",
          "serialCodes",
          "totalLocal",
          "paymentMethod",
          "exchangeRate",
        ].map((key) => [key, values[key.toLowerCase()]]),
      ),
    );
    if (!Number.isFinite(Date.parse(row.date))) throw new Error("Invalid sale date");
    const cached = backup.sales.find((s) => (s.receiptId ?? String(s.number)) === row.receiptId);
    const number = Number(row.receiptId);
    const paymentMethod =
      row.paymentMethod === "cash" || row.paymentMethod === "نقداً"
        ? "cash"
        : row.paymentMethod === "bankak" || row.paymentMethod === "تحويل بنكي - بنكك"
          ? "bankak"
          : null;
    if (!paymentMethod) throw new Error("Unknown payment method");
    return {
      id: cached?.id ?? `sheet-${row.receiptId}`,
      receiptId: row.receiptId,
      number: Number.isInteger(number) && number > 0 ? number : index + 1,
      createdAt: row.date,
      total: row.totalLocal,
      paymentMethod,
      exchangeRate: row.exchangeRate,
      summaryOnly: !cached || cached.summaryOnly === true,
      // The compact Sheets record has summaries, not unit prices; keep original lines when cached.
      lines: cached?.lines ?? [
        {
          productId: `sheet-${row.receiptId}`,
          barcode: "",
          name: row.itemsSummary,
          serial: row.serialCodes,
          price: row.totalLocal,
          quantity: 1,
        },
      ],
    };
  });
  let settings = backup.settings;
  let exchangeRate = backup.exchangeRate;
  let control = backup.control;
  const row =
    data.settings &&
    (typeof data.settings["localCurrency"] === "object"
      ? data.settings
      : canonicalSettings(data.settings));
  if (row) {
    if (typeof row["localCurrency"] === "object") {
      settings = normalizeSettings(row);
    } else {
      const symbol =
        typeof row["foreignSymbol"] === "string"
          ? row["foreignSymbol"]
          : settings.importCurrencySymbol;
      const name =
        typeof row["foreignCurrency"] === "string"
          ? row["foreignCurrency"]
          : importCurrency(settings).name;
      const currencies = settings.importCurrencies.some((c) => c.symbol === symbol)
        ? settings.importCurrencies.map((c) => (c.symbol === symbol ? { name, symbol } : c))
        : [...settings.importCurrencies, { name, symbol }];
      settings = normalizeSettings({
        storeName: row["storeName"],
        colors: {
          primary: row["primaryColor"],
          background: row["bgColor"],
          text: row["textColor"],
        },
        localCurrency: { name: row["localCurrency"], symbol: row["localSymbol"] },
        importCurrencies: currencies,
        importCurrencySymbol: symbol,
        extraField: {
          label: row["serialLabel"],
          enabled:
            row["showSerial"] !== false && String(row["showSerial"]).toLowerCase() !== "false",
        },
        scannerEnabled: row["scannerEnabled"] ?? settings.scannerEnabled,
        whatsappEnabled: row["whatsappEnabled"] ?? settings.whatsappEnabled,
        quickSaleEnabled: row["quickSaleEnabled"] ?? settings.quickSaleEnabled,
        showHeaderLogo:
          row["showHeaderLogo"] === undefined
            ? settings.showHeaderLogo
            : row["showHeaderLogo"] !== false && String(row["showHeaderLogo"]).toLowerCase() !== "false",
        storeLogo: row["storeLogo"] ?? settings.storeLogo,
        licenseKey:
          typeof row["licenseKey"] === "string" && row["licenseKey"].trim()
            ? row["licenseKey"].trim()
            : settings.licenseKey,
        receipt: {
          logo: row["receiptLogo"] ?? settings.receipt.logo,
          phone: row["storePhone"] ?? settings.receipt.phone,
          address: row["storeAddress"] ?? settings.receipt.address,
          footer: row["receiptFooter"] ?? settings.receipt.footer,
          paperSize: row["receiptPaperSize"] ?? settings.receipt.paperSize,
        },
        ownerPin: cleanOwnerPin(row["ownerPin"]) ?? settings.ownerPin,
      });
      // A store script that predates the owner screen has none of these cells.
      if (ownerControlSupported(raw)) {
        control = normalizeControl({
          locked: row["remoteLock"],
          message: row["ownerMessage"],
          audit: row["auditLog"],
        });
      }
    }
    const rate = Number(row["exchangeRate"]);
    if (Number.isFinite(rate) && rate >= 0) exchangeRate = rate;
  }
  const cart = backup.cart.flatMap((item) => {
    if (item.quickSale) return [item];
    const product = products.find((p) => p.id === item.productId);
    const quantity = Math.min(item.quantity, product?.stock ?? 0);
    return quantity > 0 ? [{ ...item, quantity }] : [];
  });
  return { products, sales, settings, exchangeRate, cart, control };
}

/** Whether the store's sheet keeps the owner's lock, message and rate log. */
export function ownerControlSupported(raw: unknown): boolean {
  const data = responseSchema.safeParse(raw);
  return data.success && data.data.settings !== null && "remotelock" in fields(data.data.settings);
}
