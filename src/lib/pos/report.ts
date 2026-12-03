// Pure text of a sales report, shared by the cashier's daily stats and the owner's summary.
import { formatMoney } from "./config";
import { summarizeProductSales, summarizeSales } from "./logic";
import type { Sale, Settings } from "./types";

export function dayRange(now: Date): { from: Date; to: Date } {
  return {
    from: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
    to: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1),
  };
}

export function salesReportText(
  sales: Sale[],
  settings: Settings,
  range: { from: Date; to: Date },
  title: string,
): string {
  const money = (value: number) => formatMoney(value, settings.localCurrency.symbol);
  const totals = summarizeSales(sales, range.from, range.to);
  const products = summarizeProductSales(sales, range.from, range.to);
  const date = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { dateStyle: "medium" }).format(
    range.from,
  );
  return [
    `${title} — ${settings.storeName}`,
    `التاريخ: ${date}`,
    "",
    `إجمالي النقدي (كاش): ${money(totals.cash)}`,
    `إجمالي التحويلات (بنكك): ${money(totals.bankak)}`,
    `الإجمالي الكلي: ${money(totals.total)}`,
    `عدد الفواتير: ${totals.count}`,
    ...(products.length
      ? [
          "",
          "المنتجات المباعة:",
          ...products.map(
            (product, index) =>
              `${index + 1}. ${product.name} — الكمية ${product.quantity} — ${money(product.total)}`,
          ),
        ]
      : []),
  ].join("\n");
}

/** Opens WhatsApp with the text ready, leaving the choice of chat to the sender. */
export function whatsappTextUrl(text: string): string {
  return `whatsapp://send?text=${encodeURIComponent(text)}`;
}
