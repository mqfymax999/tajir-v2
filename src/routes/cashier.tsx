import { createFileRoute } from "@tanstack/react-router";
import {
  Banknote,
  Landmark,
  Minus,
  Plus,
  Printer,
  ReceiptText,
  ScanBarcode,
  Search,
  Trash2,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { CameraScannerDialog, type ScanResult } from "@/components/pos/CameraScanner";
import { DailyStatsDialog } from "@/components/pos/DailyStatsDialog";
import { MobileScannerDialog } from "@/components/pos/MobileScanner";
import { QuickSaleDialog } from "@/components/pos/QuickSaleDialog";
import { ReceiptDialog } from "@/components/pos/ReceiptDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PAYMENT_LABELS, formatDateTime } from "@/lib/pos/config";
import {
  cartLines,
  finalPrice,
  importCurrency,
  linesTotal,
  searchProducts,
  searchSales,
  summarizeSales,
} from "@/lib/pos/logic";
import { printReceipt } from "@/lib/pos/print";
import { privateMoney, useFinancialPrivacy } from "@/lib/pos/privacy";
import { posActions, usePosState } from "@/lib/pos/store";
import type { PaymentMethod, Product, Result, Sale } from "@/lib/pos/types";
import { cn } from "@/lib/utils";
import { usePeerScanner } from "@/hooks/use-peer-scanner";

const title = "نقطة البيع";
const description = "امسح الباركود أو ابحث بالاسم، أضف للسلة وأتمم البيع نقداً أو عبر بنكك.";

export const Route = createFileRoute("/cashier")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CashierPage,
});

const PAYMENT_OPTIONS = [
  { value: "cash", icon: Banknote },
  { value: "bankak", icon: Landmark },
] as const;

function CashierPage() {
  const state = usePosState();
  const [query, setQuery] = useState("");
  const [payment, setPayment] = useState<PaymentMethod>("cash");
  const searchRef = useRef<HTMLInputElement>(null);

  const [salesQuery, setSalesQuery] = useState("");
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);
  const [mobileSessionStarted, setMobileSessionStarted] = useState(false);
  const mobileSession = usePeerScanner(
    "host",
    mobileSessionStarted && state.settings.scannerEnabled,
    "",
    handleScannedCode,
  );
  const numbersHidden = useFinancialPrivacy();
  const { localCurrency, extraField } = state.settings;
  const foreign = importCurrency(state.settings);
  const showExtra = extraField.enabled;
  const money = (value: number) => privateMoney(value, localCurrency.symbol, numbersHidden);

  const matches = searchProducts(state.products, query, showExtra);
  const lines = cartLines(state);
  const total = linesTotal(lines);
  const newestFirst = [...state.sales].reverse();
  // The log shows the latest 20 sales; a search looks through all of them.
  const shownSales = salesQuery.trim()
    ? searchSales(newestFirst, salesQuery, showExtra)
    : newestFirst.slice(0, 20);
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);
  const today = summarizeSales(state.sales, dayStart, dayEnd);

  function report(result: Result) {
    if (!result.ok) toast.error(result.error);
  }

  function addProduct(product: Product) {
    report(posActions.addToCart(product.id));
    setQuery("");
    searchRef.current?.focus();
  }

  function handleScannedCode(code: string): ScanResult {
    const product = state.products.find((item) => item.barcode === code);
    if (!product) {
      const message = "الكود غير مسجل في المخزن";
      toast.error(message);
      return { ok: false, message };
    }
    const result = posActions.addToCart(product.id);
    if (!result.ok) {
      toast.error(result.error);
      return { ok: false, message: result.error };
    }
    const message = `تمت إضافة ${product.name} إلى السلة`;
    toast.success(message);
    return { ok: true, message };
  }

  // A barcode scanner types the digits then presses Enter, which lands here.
  function handleSearch(event: FormEvent) {
    event.preventDefault();
    const text = query.trim();
    if (!text) return;
    const exact = state.products.find((p) => p.barcode === text);
    const target = exact ?? (matches.length === 1 ? matches[0] : undefined);
    if (target) {
      addProduct(target);
    } else if (matches.length > 1) {
      toast.info("اختر المنتج من القائمة");
    } else {
      toast.error("لا يوجد منتج بهذا الباركود أو الاسم");
      setQuery("");
    }
  }

  function handleCheckout() {
    const result = posActions.checkout(payment);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    const { sale } = result;
    toast.success(`تم البيع — إيصال رقم ${sale.receiptId ?? sale.number}`);
    setReceiptSale(sale);
    setPayment("cash");
    searchRef.current?.focus();
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6">
      <h1 className="text-3xl font-extrabold">نقطة البيع</h1>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        <Card>
          <CardContent className="space-y-4 pt-6">
            <form onSubmit={handleSearch} role="search" className="relative">
              <ScanBarcode
                className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                ref={searchRef}
                autoFocus
                autoComplete="off"
                aria-label="بحث بالباركود أو الاسم"
                placeholder="امسح الباركود أو اكتب اسم المنتج ثم Enter"
                className="h-14 ps-11 text-lg"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </form>

            {(state.settings.scannerEnabled || state.settings.quickSaleEnabled) && (
              <div className="flex flex-wrap gap-2 border-t pt-4" aria-label="أدوات البيع">
                {state.settings.scannerEnabled && (
                  <>
                    <CameraScannerDialog onCode={handleScannedCode} />
                    <MobileScannerDialog
                      peerId={mobileSession.peerId}
                      status={mobileSession.status}
                      connected={mobileSession.connected}
                      onStart={() => setMobileSessionStarted(true)}
                    />
                  </>
                )}
                {state.settings.quickSaleEnabled && <QuickSaleDialog />}
              </div>
            )}

            {state.products.length === 0 ? (
              <p className="py-10 text-center text-muted-foreground">
                لا توجد منتجات بعد. أضف المنتجات من شاشة "المنتجات والباركود".
              </p>
            ) : matches.length === 0 ? (
              <p className="py-10 text-center text-muted-foreground">لا توجد نتائج مطابقة.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="المنتجات">
                {matches.map((product) => {
                  const price = finalPrice(product, state.exchangeRate);
                  return (
                    <li key={product.id}>
                      <button
                        type="button"
                        disabled={product.stock === 0}
                        onClick={() => addProduct(product)}
                        className="flex h-full w-full flex-col gap-1 rounded-lg border bg-card p-3 text-start transition-colors hover:border-primary hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span className="font-semibold">{product.name}</span>
                        <span className="text-sm font-bold tabular-nums text-muted-foreground">
                          {product.barcode}
                        </span>
                        {showExtra && product.serial && (
                          <span className="text-xs font-bold tabular-nums text-muted-foreground">
                            {extraField.label}: <span dir="ltr">{product.serial}</span>
                          </span>
                        )}
                        <span className="mt-auto flex items-center justify-between gap-2 pt-2">
                          <span className="flex flex-col">
                            <span className="text-lg font-bold tabular-nums text-primary">
                              {price === null ? "أدخل سعر الصرف" : money(price)}
                            </span>
                            {product.currency === "import" && (
                              <span className="text-xs font-bold tabular-nums text-muted-foreground">
                                {privateMoney(product.price, foreign.symbol, numbersHidden)}
                              </span>
                            )}
                          </span>
                          <Badge variant={product.stock === 0 ? "destructive" : "secondary"}>
                            {product.stock === 0 ? "نفد" : `متوفر ${product.stock}`}
                          </Badge>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="lg:sticky lg:top-24">
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle>سلة المشتريات</CardTitle>
            {lines.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => posActions.clearCart()}>
                تفريغ
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {lines.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground">
                السلة فارغة. امسح باركود منتج للبدء.
              </p>
            ) : (
              <ul className="divide-y" aria-label="محتويات السلة">
                {lines.map((line) => (
                  <li key={line.productId} className="space-y-2 py-3">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{line.name}</p>
                        {showExtra && line.serial && (
                          <p className="truncate text-xs font-bold tabular-nums text-muted-foreground">
                            {extraField.label}: <span dir="ltr">{line.serial}</span>
                          </p>
                        )}
                        <p className="text-sm font-bold tabular-nums text-muted-foreground">
                          {money(line.price)}
                        </p>
                      </div>
                      <p className="shrink-0 text-lg font-bold tabular-nums">
                        {money(line.price * line.quantity)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-8"
                        aria-label={`إنقاص كمية ${line.name}`}
                        onClick={() =>
                          report(posActions.setCartQuantity(line.productId, line.quantity - 1))
                        }
                      >
                        <Minus aria-hidden />
                      </Button>
                      <span
                        className="w-8 text-center text-lg font-bold tabular-nums"
                        aria-label={`الكمية من ${line.name}`}
                      >
                        {line.quantity}
                      </span>
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-8"
                        aria-label={`زيادة كمية ${line.name}`}
                        onClick={() =>
                          report(posActions.setCartQuantity(line.productId, line.quantity + 1))
                        }
                      >
                        <Plus aria-hidden />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="ms-auto size-8 text-destructive hover:text-destructive"
                        aria-label={`حذف ${line.name} من السلة`}
                        onClick={() => report(posActions.setCartQuantity(line.productId, 0))}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex items-center justify-between rounded-lg bg-secondary px-4 py-3">
              <span className="text-lg font-bold">الإجمالي</span>
              <span
                className="text-3xl font-extrabold tabular-nums text-primary"
                data-testid="cart-total"
              >
                {money(total)}
              </span>
            </div>

            <div role="radiogroup" aria-label="طريقة الدفع" className="grid grid-cols-2 gap-2">
              {PAYMENT_OPTIONS.map(({ value, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={payment === value}
                  onClick={() => setPayment(value)}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-lg border px-2 py-3 text-sm font-medium transition-colors",
                    payment === value
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-card hover:bg-accent",
                  )}
                >
                  <Icon className="size-5" aria-hidden />
                  {PAYMENT_LABELS[value]}
                </button>
              ))}
            </div>

            <Button
              size="lg"
              className="h-16 w-full text-xl font-bold"
              disabled={lines.length === 0}
              onClick={handleCheckout}
            >
              إتمام البيع
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle>سجل المبيعات</CardTitle>
          <Badge variant="secondary">{state.sales.length} عملية</Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          <section aria-label="ملخص مبيعات اليوم" className="space-y-2">
            <h3 className="text-sm font-bold text-muted-foreground">
              مبيعات اليوم ({today.count} عملية)
            </h3>
            <dl className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg border bg-card px-4 py-3">
                <dt className="text-sm text-muted-foreground">إجمالي النقدي</dt>
                <dd className="text-xl font-extrabold tabular-nums" data-testid="today-cash">
                  {money(today.cash)}
                </dd>
              </div>
              <div className="rounded-lg border bg-card px-4 py-3">
                <dt className="text-sm text-muted-foreground">إجمالي التحويل البنكي</dt>
                <dd className="text-xl font-extrabold tabular-nums" data-testid="today-bankak">
                  {money(today.bankak)}
                </dd>
              </div>
              <div className="rounded-lg bg-secondary px-4 py-3">
                <dt className="text-sm text-muted-foreground">الإجمالي الكلي</dt>
                <dd
                  className="text-xl font-extrabold tabular-nums text-primary"
                  data-testid="today-total"
                >
                  {money(today.total)}
                </dd>
              </div>
            </dl>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-56 flex-1">
              <Search
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                type="search"
                autoComplete="off"
                aria-label="بحث في سجل المبيعات"
                placeholder={
                  showExtra ? `ابحث برقم الإيصال أو ${extraField.label}` : "ابحث برقم الإيصال"
                }
                className="ps-9"
                value={salesQuery}
                onChange={(e) => setSalesQuery(e.target.value)}
              />
            </div>
            <DailyStatsDialog />
          </div>

          {state.sales.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">لم تسجل أي عملية بيع بعد.</p>
          ) : shownSales.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">لا توجد عملية بيع مطابقة.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-start">رقم الإيصال</TableHead>
                  <TableHead className="text-start">التاريخ</TableHead>
                  <TableHead className="text-start">المنتجات</TableHead>
                  <TableHead className="text-start">طريقة الدفع</TableHead>
                  <TableHead className="text-start">الإجمالي</TableHead>
                  <TableHead className="text-end">الإيصال</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownSales.map((sale) => (
                  <TableRow key={sale.id}>
                    <TableCell className="text-base font-bold tabular-nums">
                      {sale.receiptId ?? sale.number}
                    </TableCell>
                    <TableCell>{formatDateTime(sale.createdAt)}</TableCell>
                    <TableCell>
                      {sale.lines.map((line) => (
                        <p key={line.productId}>
                          {line.name}
                          {!sale.summaryOnly && ` × ${line.quantity}`}
                          {showExtra && line.serial && (
                            <span className="ms-2 text-xs font-bold tabular-nums text-muted-foreground">
                              {extraField.label}: <span dir="ltr">{line.serial}</span>
                            </span>
                          )}
                        </p>
                      ))}
                    </TableCell>
                    <TableCell>{PAYMENT_LABELS[sale.paymentMethod]}</TableCell>
                    <TableCell className="text-base font-bold tabular-nums">
                      {money(sale.total)}
                    </TableCell>
                    <TableCell className="text-end">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`عرض فاتورة رقم ${sale.receiptId ?? sale.number}`}
                          onClick={() => setReceiptSale(sale)}
                        >
                          <ReceiptText aria-hidden />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`طباعة إيصال رقم ${sale.receiptId ?? sale.number}`}
                          onClick={() => printReceipt(sale)}
                        >
                          <Printer aria-hidden />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {receiptSale && (
        <ReceiptDialog
          key={receiptSale.id}
          sale={receiptSale}
          onClose={() => setReceiptSale(null)}
        />
      )}
    </main>
  );
}
