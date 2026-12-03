// Printing runs in a hidden iframe so each job gets its own paper size (label or receipt)
// without touching the app's page. Browser-only: call from event handlers.
import { PAYMENT_LABELS, formatDateTime, formatMoney } from "./config";
import { summarizeProductSales, summarizeSales } from "./logic";
import { getPosState } from "./store";
import type { Sale, Settings } from "./types";

const FRAME_ID = "pos-print-frame";

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

export async function barcodeSvg(value: string): Promise<string> {
  const { default: JsBarcode } = await import("jsbarcode");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  JsBarcode(svg, value, {
    format: "CODE128",
    width: 2,
    height: 46,
    margin: 0,
    fontSize: 14,
    textMargin: 1,
  });
  return svg.outerHTML;
}

function printHtml(body: string, css: string): void {
  document.getElementById(FRAME_ID)?.remove();
  const frame = document.createElement("iframe");
  frame.id = FRAME_ID;
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;inset-inline-start:-9999px;width:0;height:0;border:0";
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  };
  frame.srcdoc = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
*{box-sizing:border-box}html,body{margin:0;padding:0;color:#000;background:#fff;font-family:Cairo,Tahoma,Arial,sans-serif}
${css}</style></head><body>${body}</body></html>`;
  document.body.appendChild(frame);
}

// Label layout: store name on top, barcode with its number in the middle, product name below. No price.
export async function printBarcodeLabel(item: { name: string; barcode: string }): Promise<void> {
  const svg = await barcodeSvg(item.barcode);
  const { storeName } = getPosState().settings;
  printHtml(
    `<div class="label"><div class="store">${escapeHtml(storeName)}</div>${svg}<div class="name">${escapeHtml(item.name)}</div></div>`,
    `@page{size:50mm 30mm;margin:0}
.label{width:50mm;height:30mm;padding:1.5mm 2mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;overflow:hidden;page-break-after:avoid}
.store,.name{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.store{font-size:8pt;font-weight:700}
svg{width:42mm;height:15mm}
.name{font-size:8.5pt;font-weight:700}`,
  );
}

/** Prints the current product in 3 × 8 label grids on ordinary A4 paper. */
export async function printBarcodeA4(
  item: { name: string; barcode: string },
  copies: number,
): Promise<void> {
  if (!Number.isInteger(copies) || copies < 1 || copies > 240)
    throw new Error("عدد النسخ يجب أن يكون بين 1 و240");
  const svg = await barcodeSvg(item.barcode);
  const { storeName } = getPosState().settings;
  const label = `<div class="a4-label"><div class="store">${escapeHtml(storeName)}</div>${svg}<div class="name">${escapeHtml(item.name)}</div></div>`;
  const pages: string[] = [];
  for (let start = 0; start < copies; start += 24) {
    const count = Math.min(24, copies - start);
    pages.push(`<section class="sheet">${Array.from({ length: count }, () => label).join("")}</section>`);
  }
  printHtml(
    pages.join(""),
    `@page{size:A4;margin:8mm}
.sheet{display:grid;grid-template-columns:repeat(3,60mm);grid-auto-rows:32mm;gap:2mm;justify-content:center;page-break-after:always}
.sheet:last-child{page-break-after:auto}
.a4-label{width:60mm;height:32mm;padding:1.5mm 2mm;border:1px dashed #aaa;display:flex;flex-direction:column;align-items:center;justify-content:space-between;overflow:hidden}
.store,.name{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.store{font-size:8pt;font-weight:700}
.a4-label svg{width:51mm;height:17mm}
.name{font-size:9pt;font-weight:700}`,
  );
}

function receiptMarkup(sale: Sale, settings: Settings): string {
  const { storeName, localCurrency, extraField, receipt } = settings;
  const money = (value: number) => escapeHtml(formatMoney(value, localCurrency.symbol));
  const rows = sale.lines
    .map(
      (line) =>
        `<tr><td>${escapeHtml(line.name)}${line.quickSale ? "<br><small>صنف بيع سريع</small>" : ""}<br>${extraField.enabled && line.serial ? `<small>${escapeHtml(extraField.label)}: ${escapeHtml(line.serial)}</small><br>` : ""}${sale.summaryOnly ? "" : `<small>${line.quantity} × ${money(line.price)}</small>`}</td><td class="amount">${money(line.price * line.quantity)}</td></tr>`,
    )
    .join("");
  return `<div class="receipt">
${receipt.logo ? `<img class="logo" src="${escapeHtml(receipt.logo)}" alt="">` : ""}
<h1>${escapeHtml(storeName)}</h1>
${receipt.phone ? `<p class="meta">${escapeHtml(receipt.phone)}</p>` : ""}
${receipt.address ? `<p class="meta">${escapeHtml(receipt.address)}</p>` : ""}
<p class="meta">إيصال رقم ${escapeHtml(String(sale.receiptId ?? sale.number))}<br>${escapeHtml(formatDateTime(sale.createdAt))}</p>
<table>${rows}</table>
<div class="total"><span>الإجمالي</span><span>${money(sale.total)}</span></div>
<p class="meta">طريقة الدفع: ${escapeHtml(PAYMENT_LABELS[sale.paymentMethod])}</p>
<p class="thanks">${escapeHtml(receipt.footer)}</p>
</div>`;
}

export function printReceipt(sale: Sale): void {
  const settings = getPosState().settings;
  const paperSize = settings.receipt.paperSize;
  const page = paperSize === "A4" ? "A4" : paperSize;
  const margin = paperSize === "A4" ? "12mm" : "0";
  const width = paperSize === "A4" ? "100%" : paperSize;
  printHtml(
    receiptMarkup(sale, settings),
    `@page{size:${page}${paperSize === "A4" ? "" : " auto"};margin:${margin}}
.receipt{width:${width};margin:0 auto;padding:${paperSize === "A4" ? "0" : "3mm"};font-size:${paperSize === "80mm" ? "10pt" : "9pt"}}
.logo{display:block;max-width:45mm;max-height:25mm;margin:0 auto 2mm;object-fit:contain}
h1{font-size:${paperSize === "A4" ? "18pt" : "12pt"};text-align:center;margin:0 0 1mm}
.meta{text-align:center;margin:1mm 0;font-size:8pt}
table{width:100%;border-collapse:collapse;margin:2mm 0;border-top:1px dashed #000;border-bottom:1px dashed #000}
td{padding:1mm 0;vertical-align:top;border-bottom:1px dotted #ccc}
small{font-size:7.5pt}
.amount{text-align:left;white-space:nowrap}
.total{display:flex;justify-content:space-between;font-size:11pt;font-weight:700}
.thanks{text-align:center;margin-top:3mm;font-weight:700;white-space:pre-wrap}`,
  );
}

/** Today's report on the receipt paper the store already prints on. */
export function printSalesReport(sales: Sale[], range: { from: Date; to: Date }): void {
  const settings = getPosState().settings;
  const money = (value: number) => escapeHtml(formatMoney(value, settings.localCurrency.symbol));
  const totals = summarizeSales(sales, range.from, range.to);
  const rows = summarizeProductSales(sales, range.from, range.to)
    .map(
      (product) =>
        `<tr><td>${escapeHtml(product.name)}</td><td class="qty">${product.quantity}</td><td class="amount">${money(product.total)}</td></tr>`,
    )
    .join("");
  const paperSize = settings.receipt.paperSize;
  const wide = paperSize === "A4";
  printHtml(
    `<div class="report"><h1>${escapeHtml(settings.storeName)}</h1>
<p class="meta">تقرير إحصائيات اليوم<br>${escapeHtml(formatDateTime(new Date().toISOString()))}</p>
<div class="line"><span>إجمالي النقدي (كاش)</span><span>${money(totals.cash)}</span></div>
<div class="line"><span>إجمالي التحويلات (بنكك)</span><span>${money(totals.bankak)}</span></div>
<div class="line total"><span>الإجمالي (${totals.count} عملية)</span><span>${money(totals.total)}</span></div>
${rows ? `<table><tr><th>المنتج</th><th class="qty">الكمية</th><th class="amount">الإجمالي</th></tr>${rows}</table>` : `<p class="meta">لا توجد مبيعات اليوم.</p>`}</div>`,
    `@page{size:${paperSize}${wide ? "" : " auto"};margin:${wide ? "12mm" : "0"}}
.report{width:${wide ? "100%" : paperSize};margin:0 auto;padding:${wide ? "0" : "3mm"};font-size:${paperSize === "58mm" ? "9pt" : "10pt"}}
h1{font-size:${wide ? "18pt" : "12pt"};text-align:center;margin:0 0 1mm}
.meta{text-align:center;margin:1mm 0 3mm;font-size:8pt}
.line{display:flex;justify-content:space-between;gap:2mm;padding:1mm 0;font-weight:700}
.total{border-top:1px dashed #000;font-size:11pt}
table{width:100%;border-collapse:collapse;margin-top:3mm;border-top:1px dashed #000}
th,td{padding:1mm 0;text-align:right;vertical-align:top;border-bottom:1px dotted #ccc}
.qty{text-align:center;white-space:nowrap;padding:1mm 2mm}
.amount{text-align:left;white-space:nowrap}`,
  );
}
