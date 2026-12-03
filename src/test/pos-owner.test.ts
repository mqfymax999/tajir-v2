import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/pos/config";
import {
  EMPTY_STATE,
  cleanOwnerPin,
  normalizeControl,
  recordRateChange,
  summarizeSales,
  validateSettings,
} from "@/lib/pos/logic";
import { auditTrail, newSaleIds, ownerPinMatches, periodRange } from "@/lib/pos/owner";
import { decodeRemote, ownerControlSupported, salePayload, settingsPayload } from "@/lib/pos/remote";
import { salesReportText } from "@/lib/pos/report";
import type { Sale } from "@/lib/pos/types";

function sale(id: string, createdAt: string, total: number, paymentMethod: Sale["paymentMethod"]): Sale {
  return {
    id,
    number: Number(id),
    createdAt,
    total,
    paymentMethod,
    lines: [{ productId: `p${id}`, barcode: "", name: `صنف ${id}`, serial: "", price: total, quantity: 1 }],
  };
}
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString();
const now = new Date(2026, 11, 3, 10, 30);
const sales = [
  sale("1", at(1), 1000, "cash"),
  sale("2", at(2, 9), 2000, "bankak"),
  sale("3", at(2, 23), 500, "cash"),
  sale("4", at(3, 8), 700, "cash"),
  sale("5", at(3, 9), 300, "bankak"),
  sale("6", new Date(2026, 10, 30, 12).toISOString(), 9999, "cash"),
];
const totalsFor = (period: "today" | "yesterday" | "month") => {
  const range = periodRange(period, now);
  return summarizeSales(sales, range.from, range.to);
};

describe("owner date filters", () => {
  it("today shows cash, bank transfers and the number of receipts of today only", () => {
    expect(totalsFor("today")).toEqual({ cash: 700, bankak: 300, total: 1000, count: 2 });
  });
  it("yesterday covers the whole previous day", () => {
    expect(totalsFor("yesterday")).toEqual({ cash: 500, bankak: 2000, total: 2500, count: 2 });
  });
  it("this month starts on the first and leaves last month out", () => {
    expect(totalsFor("month")).toEqual({ cash: 2200, bankak: 2300, total: 4500, count: 5 });
  });
});

describe("owner PIN", () => {
  it("defaults to 0000 and survives a sheet that stored it as the number 0", () => {
    expect(DEFAULT_SETTINGS.ownerPin).toBe("0000");
    expect(cleanOwnerPin(0)).toBe("0000");
    expect(cleanOwnerPin(123)).toBe("0123");
    expect(cleanOwnerPin("")).toBeNull();
  });
  it("accepts only 4 to 8 digits in settings", () => {
    expect(validateSettings({ ...DEFAULT_SETTINGS, ownerPin: "123" })).not.toBeNull();
    expect(validateSettings({ ...DEFAULT_SETTINGS, ownerPin: "12a4" })).not.toBeNull();
    expect(validateSettings({ ...DEFAULT_SETTINGS, ownerPin: "482913" })).toBeNull();
  });
  it("lets the owner in only with the store's PIN", () => {
    const settings = { ...DEFAULT_SETTINGS, ownerPin: "4821" };
    expect(ownerPinMatches(settings, " 4821 ")).toBe(true);
    expect(ownerPinMatches(settings, "0000")).toBe(false);
  });
});

describe("audit log", () => {
  it("collapses the keystrokes of one rate edit into a single entry", () => {
    let audit = recordRateChange([], { at: at(3, 8), from: 600, to: 7, by: "cashier" });
    audit = recordRateChange(audit, { at: at(3, 8), from: 7, to: 70, by: "cashier" });
    audit = recordRateChange(audit, { at: at(3, 8), from: 70, to: 700, by: "cashier" });
    expect(audit).toEqual([{ at: at(3, 8), from: 600, to: 700, by: "cashier" }]);
  });
  it("keeps separate entries for the owner and for later edits, and drops a reverted edit", () => {
    const first = recordRateChange([], { at: at(3, 8), from: 600, to: 700, by: "cashier" });
    const owner = recordRateChange(first, { at: at(3, 8), from: 700, to: 720, by: "owner" });
    expect(owner).toHaveLength(2);
    const later = recordRateChange(first, { at: at(3, 9), from: 700, to: 710, by: "cashier" });
    expect(later).toHaveLength(2);
    expect(recordRateChange(first, { at: at(3, 8), from: 700, to: 600, by: "cashier" })).toEqual([]);
  });
  it("lists quick sales and rate changes, newest first", () => {
    const quick: Sale = { ...sale("7", at(3, 9), 150, "cash") };
    quick.lines = [{ ...quick.lines[0]!, name: "شاحن", quickSale: true }];
    expect(salePayload(quick, 700).sale.itemsSummary).toBe("شاحن × 1 (بيع سريع)");
    // The owner's device only sees the sheet's summary text.
    const fromSheet = decodeRemote(
      { products: [], sales: [{ ...salePayload(quick, 700).sale }, salePayload(sales[3]!, 700).sale], settings: null },
      EMPTY_STATE,
    );
    const trail = auditTrail(
      fromSheet.sales,
      { locked: false, message: null, audit: [{ at: at(3, 10), from: 700, to: 720, by: "owner" }] },
      DEFAULT_SETTINGS,
    );
    expect(trail.map((row) => row.kind)).toEqual(["rate", "quick"]);
    expect(trail[0]?.text).toContain("من 700 إلى 720");
    expect(trail[1]?.text).toContain("شاحن");
  });
});

describe("owner control through the Settings sheet", () => {
  const control = {
    locked: true,
    message: { id: "m1", text: "أغلق الدرج", sentAt: at(3, 9) },
    audit: [{ at: at(3, 8), from: 600, to: 700, by: "cashier" as const }],
  };
  it("round-trips the PIN, lock, message and rate log under spreadsheet headers", () => {
    const sent = settingsPayload({ ...DEFAULT_SETTINGS, ownerPin: "0042" }, 700, control).settings;
    const raw = {
      products: [],
      sales: [],
      settings: {
        Store_Name: sent.storeName,
        Local_Currency: sent.localCurrency,
        Local_Symbol: sent.localSymbol,
        Foreign_Currency: sent.foreignCurrency,
        Foreign_Symbol: sent.foreignSymbol,
        Exchange_Rate: 700,
        Owner_Pin: 42,
        Remote_Lock: sent.remoteLock,
        Owner_Message: sent.ownerMessage,
        Audit_Log: sent.auditLog,
      },
    };
    const result = decodeRemote(raw, EMPTY_STATE);
    expect(ownerControlSupported(raw)).toBe(true);
    expect(result.settings.ownerPin).toBe("0042");
    expect(result.control).toEqual(control);
  });
  it("keeps the local lock and PIN when the store script has no owner columns", () => {
    const raw = { products: [], sales: [], settings: { Store_Name: "متجر", Exchange_Rate: 650 } };
    const backup = { ...EMPTY_STATE, control, settings: { ...DEFAULT_SETTINGS, ownerPin: "7788" } };
    const result = decodeRemote(raw, backup);
    expect(ownerControlSupported(raw)).toBe(false);
    expect(result.control).toEqual(control);
    expect(result.settings.ownerPin).toBe("7788");
    expect(result.exchangeRate).toBe(650);
  });
  it("reads an unlocked, empty control from blank or OPEN cells", () => {
    expect(normalizeControl({ locked: "OPEN", message: "", audit: "" })).toEqual(EMPTY_STATE.control);
    expect(normalizeControl({ locked: "LOCKED" }).locked).toBe(true);
  });
});

describe("new sale alert and summary", () => {
  it("reports only receipts unseen at the previous refresh", () => {
    expect(newSaleIds(new Set(["1", "2", "3", "4", "6"]), sales)).toEqual(["5"]);
    expect(newSaleIds(new Set(sales.map((s) => s.id)), sales)).toEqual([]);
  });
  it("summarises today's cash, transfers, receipts and items", () => {
    const text = salesReportText(sales, DEFAULT_SETTINGS, periodRange("today", now), "ملخص اليوم");
    expect(text).toContain("إجمالي النقدي (كاش): 700 ج.س");
    expect(text).toContain("إجمالي التحويلات (بنكك): 300 ج.س");
    expect(text).toContain("عدد الفواتير: 2");
    expect(text).toContain("صنف 4 — الكمية 1 — 700 ج.س");
    expect(text).not.toContain("صنف 1 ");
  });
});
