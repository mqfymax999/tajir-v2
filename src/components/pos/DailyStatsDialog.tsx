import { useState } from "react";
import { ChartColumn } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { summarizeProductSales, summarizeSales } from "@/lib/pos/logic";
import { printSalesReport } from "@/lib/pos/print";
import { privateMoney, useFinancialPrivacy } from "@/lib/pos/privacy";
import { salesReportText, whatsappTextUrl } from "@/lib/pos/report";
import { usePosState } from "@/lib/pos/store";

export function DailyStatsDialog() {
  const { sales, settings } = usePosState();
  const numbersHidden = useFinancialPrivacy();
  const [open, setOpen] = useState(false);
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);
  const totals = summarizeSales(sales, dayStart, dayEnd);
  const products = summarizeProductSales(sales, dayStart, dayEnd);
  const money = (value: number) =>
    privateMoney(value, settings.localCurrency.symbol, numbersHidden);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" size="lg" onClick={() => setOpen(true)}>
        <ChartColumn aria-hidden />
        إحصائيات اليوم
      </Button>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>إحصائيات اليوم</DialogTitle>
          <DialogDescription>
            ملخص النقدي وبنكك، وتفاصيل الكميات والقيم لكل منتج مباع اليوم.
          </DialogDescription>
        </DialogHeader>

        <dl className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border p-4">
            <dt className="text-sm text-muted-foreground">الكاش</dt>
            <dd className="text-2xl font-extrabold tabular-nums" data-testid="stats-cash">
              {money(totals.cash)}
            </dd>
          </div>
          <div className="rounded-lg border p-4">
            <dt className="text-sm text-muted-foreground">بنكك</dt>
            <dd className="text-2xl font-extrabold tabular-nums" data-testid="stats-bankak">
              {money(totals.bankak)}
            </dd>
          </div>
          <div className="rounded-lg bg-secondary p-4">
            <dt className="text-sm text-muted-foreground">الإجمالي ({totals.count} عملية)</dt>
            <dd className="text-2xl font-extrabold tabular-nums text-primary">
              {money(totals.total)}
            </dd>
          </div>
        </dl>

        <section aria-label="تفاصيل المنتجات المباعة اليوم" className="space-y-3">
          <h3 className="font-bold">تفاصيل المنتجات المباعة</h3>
          {products.length === 0 ? (
            <p className="rounded-lg border py-8 text-center text-muted-foreground">
              لا توجد مبيعات اليوم.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-start">المنتج</TableHead>
                  <TableHead className="text-start">الكمية</TableHead>
                  <TableHead className="text-start">الكاش</TableHead>
                  <TableHead className="text-start">بنكك</TableHead>
                  <TableHead className="text-end">الإجمالي</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((product) => (
                  <TableRow key={product.productId}>
                    <TableCell className="font-bold">{product.name}</TableCell>
                    <TableCell className="font-bold tabular-nums">{product.quantity}</TableCell>
                    <TableCell className="font-bold tabular-nums">{money(product.cash)}</TableCell>
                    <TableCell className="font-bold tabular-nums">
                      {money(product.bankak)}
                    </TableCell>
                    <TableCell className="text-end font-bold tabular-nums">
                      {money(product.total)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => printSalesReport(sales, { from: dayStart, to: dayEnd })}
          >
            طباعة التقرير
          </Button>
          <Button type="button" asChild>
            <a
              href={whatsappTextUrl(
                salesReportText(sales, settings, { from: dayStart, to: dayEnd }, "تقرير اليوم"),
              )}
            >
              إرسال التقرير عبر واتساب
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
