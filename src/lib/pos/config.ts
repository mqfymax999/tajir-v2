// Defaults for everything the merchant can change in "إعدادات المتجر", plus money/date
// formatting. Live values come from `usePosState().settings`, never from these constants.
import type { Settings } from "./types";

/** Hex twins of the palette in src/styles.css, shown in the colour pickers until one is changed. */
export const DEFAULT_COLORS = {
  primary: "#1e3160",
  background: "#f7f9fc",
  text: "#172240",
} as const;

export const DEFAULT_SETTINGS: Settings = {
  storeName: "النخبة للهواتف",
  colors: { primary: null, background: null, text: null },
  localCurrency: { name: "جنيه سوداني", symbol: "ج.س" },
  importCurrencies: [
    { name: "الدرهم الإماراتي", symbol: "AED" },
    { name: "الدولار الأمريكي", symbol: "USD" },
  ],
  importCurrencySymbol: "AED",
  extraField: { enabled: true, label: "السيريال نمبر / IMEI" },
  scannerEnabled: false,
  whatsappEnabled: false,
  quickSaleEnabled: false,
  showHeaderLogo: true,
  storeLogo: null,
  licenseKey: "",
  receipt: {
    logo: null,
    phone: "",
    address: "",
    footer: "شكراً لتسوقكم معنا",
    paperSize: "58mm",
  },
  ownerPin: "0000",
};

export const PAYMENT_LABELS = {
  cash: "نقداً",
  bankak: "تحويل بنكي - بنكك",
} as const;

export function formatMoney(value: number, symbol: string): string {
  return `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${symbol}`;
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}
