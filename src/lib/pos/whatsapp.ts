import { PAYMENT_LABELS, formatDateTime, formatMoney } from "./config";
import { normalizeWhatsappPhone } from "./logic";
import type { Sale, Settings } from "./types";

export function saleWhatsappMessage(sale: Sale, settings: Settings): string {
  const money = (value: number) => formatMoney(value, settings.localCurrency.symbol);
  const items = sale.lines.map((line, index) => {
    const details = [`${index + 1}. ${line.name}`];
    if (!sale.summaryOnly) details.push(`الكمية: ${line.quantity}`);
    if (settings.extraField.enabled && line.serial)
      details.push(`${settings.extraField.label}: ${line.serial}`);
    if (!sale.summaryOnly) details.push(`السعر: ${money(line.price * line.quantity)}`);
    return details.join("\n");
  });
  return [
    `فاتورة ${settings.storeName}`,
    `رقم الإيصال: ${sale.receiptId ?? sale.number}`,
    `التاريخ: ${formatDateTime(sale.createdAt)}`,
    "",
    ...items,
    "",
    `الإجمالي: ${money(sale.total)}`,
    `طريقة الدفع: ${PAYMENT_LABELS[sale.paymentMethod]}`,
    settings.receipt.phone ? `هاتف المتجر: ${settings.receipt.phone}` : "",
    settings.receipt.address ? `العنوان: ${settings.receipt.address}` : "",
    settings.receipt.footer,
  ]
    .filter((line) => line !== "")
    .join("\n");
}

export function whatsappSaleUrl(phone: string, sale: Sale, settings: Settings): string | null {
  const normalized = normalizeWhatsappPhone(phone);
  if (!normalized) return null;
  return `whatsapp://send?phone=${normalized}&text=${encodeURIComponent(saleWhatsappMessage(sale, settings))}`;
}
