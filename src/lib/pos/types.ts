/** A product is priced either in the import currency (converted at today's rate) or locally. */
export type PriceCurrency = "import" | "local";

export type Currency = { name: string; symbol: string };

/** #rrggbb, or null to keep the default palette. */
export type ThemeColors = {
  primary: string | null;
  background: string | null;
  text: string | null;
};

export type ReceiptPaperSize = "58mm" | "80mm" | "A4";

export type ReceiptSettings = {
  /** A resized browser-local image data URL; null when no logo is chosen. */
  logo: string | null;
  phone: string;
  address: string;
  footer: string;
  paperSize: ReceiptPaperSize;
};

export type Settings = {
  storeName: string;
  colors: ThemeColors;
  localCurrency: Currency;
  importCurrencies: Currency[];
  /** Symbol of the entry of `importCurrencies` the exchange rate applies to. */
  importCurrencySymbol: string;
  /** The optional per-product field (serial / IMEI / warranty code), stored as `serial`. */
  extraField: { enabled: boolean; label: string };
  scannerEnabled: boolean;
  whatsappEnabled: boolean;
  quickSaleEnabled: boolean;
  showHeaderLogo: boolean;
  /** Circular store logo synced via Store_Logo column; null when none. */
  storeLogo: string | null;
  /** Activation license key synced via License_Key column for the owner screen. */
  licenseKey: string;
  receipt: ReceiptSettings;
  /** 4 to 8 digits the owner enters on the remote monitoring screen. */
  ownerPin: string;
};

export type OwnerMessage = { id: string; text: string; sentAt: string };

/** One exchange-rate change, by the cashier or by the remote owner. */
export type AuditEntry = { at: string; from: number; to: number; by: "cashier" | "owner" };

/** What the remote owner controls on the cashier, carried through the Settings sheet. */
export type OwnerControl = {
  locked: boolean;
  message: OwnerMessage | null;
  audit: AuditEntry[];
};

export type Product = {
  id: string;
  barcode: string;
  name: string;
  /** Value of the optional extra field (serial, IMEI, warranty code); empty when none. */
  serial: string;
  /** Selling price in the product's own currency (see `currency`). */
  price: number;
  currency: PriceCurrency;
  stock: number;
  /** Null disables the low-stock alert for this product. */
  lowStockThreshold: number | null;
  notes: string;
  createdAt: string;
};

export type ProductInput = Pick<
  Product,
  | "barcode"
  | "name"
  | "serial"
  | "price"
  | "currency"
  | "stock"
  | "lowStockThreshold"
  | "notes"
>;

export type QuickSale = { name: string; price: number };
export type CartItem = { productId: string; quantity: number; quickSale?: QuickSale };

export type SaleLine = {
  productId: string;
  barcode: string;
  name: string;
  serial: string;
  /** Final unit price in the local currency, fixed at the exchange rate of the moment of sale. */
  price: number;
  quantity: number;
  /** A free item that was never stock and must never cause a stock deduction. */
  quickSale?: boolean;
};

export type PaymentMethod = "cash" | "bankak";

export type Sale = {
  id: string;
  receiptId?: string;
  exchangeRate?: number;
  /** Sheets retains item/serial summaries, not per-unit details, on a new device. */
  summaryOnly?: boolean;
  number: number;
  createdAt: string;
  lines: SaleLine[];
  total: number;
  paymentMethod: PaymentMethod;
};

export type PosState = {
  products: Product[];
  sales: Sale[];
  cart: CartItem[];
  /** Local-currency value of one unit of the import currency today; 0 until entered. */
  exchangeRate: number;
  settings: Settings;
  control: OwnerControl;
};

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
