import { PAYMENT_LABELS, formatDateTime } from "@/lib/pos/config";
import { privateMoney } from "@/lib/pos/privacy";
import type { Sale, Settings } from "@/lib/pos/types";
import { cn } from "@/lib/utils";

export const PREVIEW_SALE: Sale = {
  id: "receipt-preview",
  number: 1025,
  createdAt: "2026-12-02T12:30:00.000Z",
  paymentMethod: "cash",
  total: 1750,
  lines: [
    {
      productId: "preview-product",
      barcode: "123456",
      name: "سماعة بلوتوث",
      serial: "IMEI-123456",
      price: 1750,
      quantity: 1,
    },
  ],
};

export function ReceiptPreview({
  sale,
  settings,
  hideNumbers = false,
}: {
  sale: Sale;
  settings: Settings;
  hideNumbers?: boolean;
}) {
  const money = (value: number) => privateMoney(value, settings.localCurrency.symbol, hideNumbers);
  const { receipt } = settings;
  return (
    <div
      className={cn(
        "mx-auto rounded-md border bg-card p-4 text-card-foreground shadow-sm",
        receipt.paperSize === "A4"
          ? "w-full"
          : receipt.paperSize === "80mm"
            ? "max-w-sm"
            : "max-w-xs",
      )}
      data-testid="receipt-preview"
      dir="rtl"
    >
      {receipt.logo && (
        <img
          src={receipt.logo}
          alt="شعار المتجر"
          className="mx-auto mb-2 max-h-20 max-w-40 object-contain"
        />
      )}
      <h3 className="text-center text-lg font-extrabold">{settings.storeName}</h3>
      {receipt.phone && (
        <p className="text-center text-xs font-bold" dir="ltr">
          {receipt.phone}
        </p>
      )}
      {receipt.address && <p className="text-center text-xs">{receipt.address}</p>}
      <p className="mt-2 text-center text-xs">
        إيصال رقم <strong>{sale.receiptId ?? sale.number}</strong>
        <br />
        {formatDateTime(sale.createdAt)}
      </p>
      <table className="my-3 w-full border-y border-dashed text-xs">
        <tbody>
          {sale.lines.map((line, index) => (
            <tr key={`${line.productId}-${index}`} className="border-b border-dotted last:border-0">
              <td className="py-2">
                <p className="font-bold">{line.name}</p>
                {line.quickSale && <small>صنف بيع سريع</small>}
                {settings.extraField.enabled && line.serial && (
                  <p>
                    <small>
                      {settings.extraField.label}: <span dir="ltr">{line.serial}</span>
                    </small>
                  </p>
                )}
                {!sale.summaryOnly && (
                  <small>
                    {line.quantity} × {money(line.price)}
                  </small>
                )}
              </td>
              <td className="whitespace-nowrap text-end align-top font-bold">
                {money(line.price * line.quantity)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center justify-between text-base font-extrabold">
        <span>الإجمالي</span>
        <span>{money(sale.total)}</span>
      </div>
      <p className="mt-2 text-center text-xs">طريقة الدفع: {PAYMENT_LABELS[sale.paymentMethod]}</p>
      <p className="mt-3 whitespace-pre-wrap text-center text-xs font-bold">{receipt.footer}</p>
    </div>
  );
}
