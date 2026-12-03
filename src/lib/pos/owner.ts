// Pure rules of the remote owner screen: date filters, the audit trail and the PIN check.
import { formatMoney } from "./config";
import { QUICK_SALE_MARK } from "./remote";
import type { OwnerControl, Sale, Settings } from "./types";

export type OwnerPeriod = "today" | "yesterday" | "month";

export const OWNER_PERIOD_LABELS: Record<OwnerPeriod, string> = {
  today: "اليوم",
  yesterday: "أمس",
  month: "هذا الشهر",
};

/** Start (inclusive) and end (exclusive) of the period, in the device's own time zone. */
export function periodRange(period: OwnerPeriod, now: Date): { from: Date; to: Date } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (period === "today") return { from: today, to: tomorrow };
  if (period === "yesterday")
    return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1), to: today };
  return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: tomorrow };
}

export function ownerPinMatches(settings: Settings, pin: string): boolean {
  return settings.ownerPin === pin.trim();
}

/** Receipt identifiers that were not known at the previous refresh. */
export function newSaleIds(known: ReadonlySet<string>, sales: Sale[]): string[] {
  return sales.map((sale) => sale.id).filter((id) => !known.has(id));
}

export type AuditRow = { key: string; at: string; kind: "quick" | "rate"; text: string };

function hasQuickSale(sale: Sale): boolean {
  return sale.lines.some((line) => line.quickSale === true || line.name.includes(QUICK_SALE_MARK));
}

/** Sensitive operations, newest first: quick sales and exchange-rate changes. */
export function auditTrail(sales: Sale[], control: OwnerControl, settings: Settings): AuditRow[] {
  const money = (value: number) => formatMoney(value, settings.localCurrency.symbol);
  const rows: AuditRow[] = [
    ...sales.filter(hasQuickSale).map((sale) => ({
      key: `quick-${sale.id}`,
      at: sale.createdAt,
      kind: "quick" as const,
      text: `بيع سريع في الإيصال رقم ${sale.receiptId ?? sale.number}: ${sale.lines
        .map((line) => line.name)
        .join("، ")} — ${money(sale.total)}`,
    })),
    ...control.audit.map((entry, index) => ({
      key: `rate-${index}-${entry.at}`,
      at: entry.at,
      kind: "rate" as const,
      text: `تعديل سعر الصرف من ${entry.from} إلى ${entry.to} بواسطة ${
        entry.by === "owner" ? "المالك" : "الكاشير"
      }`,
    })),
  ];
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
