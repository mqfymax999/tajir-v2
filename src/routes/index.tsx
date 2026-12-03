import { createFileRoute } from "@tanstack/react-router";
import { Printer, RefreshCw, Save, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { BarcodeImage } from "@/components/pos/BarcodeImage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/pos/config";
import { finalPrice, generateBarcode, importCurrency } from "@/lib/pos/logic";
import { printBarcodeA4, printBarcodeLabel } from "@/lib/pos/print";
import { privateMoney, useFinancialPrivacy } from "@/lib/pos/privacy";
import { getPosState, posActions, usePosState } from "@/lib/pos/store";
import type { PriceCurrency, Result } from "@/lib/pos/types";
import { cn } from "@/lib/utils";

const title = "إضافة المنتجات وطباعة الباركود | نظام الكاشير";
const description = "أضف منتجات المتجر، ولّد باركود لكل منتج واطبع ملصقه الحراري.";

export const Route = createFileRoute("/")({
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
  component: ProductsPage,
});

const BARCODE_PATTERN = /^\d{4,14}$/;
const RATE_HINT = "أدخل سعر الصرف";

function newBarcode(): string {
  return generateBarcode(getPosState().products.map((p) => p.barcode));
}

function printLabel(item: { name: string; barcode: string }) {
  printBarcodeLabel(item).catch(() => toast.error("تعذرت طباعة الملصق"));
}

function ProductsPage() {
  const { products, exchangeRate, settings } = usePosState();
  const { localCurrency, extraField, storeName } = settings;
  const numbersHidden = useFinancialPrivacy();
  const foreign = importCurrency(settings);
  const currencyOptions: { value: PriceCurrency; label: string; unit: string }[] = [
    { value: "import", label: `${foreign.name} (${foreign.symbol})`, unit: foreign.symbol },
    {
      value: "local",
      label: `${localCurrency.name} (${localCurrency.symbol})`,
      unit: localCurrency.symbol,
    },
  ];
  const currencyUnit = (value: PriceCurrency) =>
    value === "import" ? foreign.symbol : localCurrency.symbol;
  const money = (value: number) => privateMoney(value, localCurrency.symbol, numbersHidden);
  const [name, setName] = useState("");
  const [serial, setSerial] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<PriceCurrency>("import");
  const [stock, setStock] = useState("");
  const [lowStockThreshold, setLowStockThreshold] = useState("");
  const [a4Copies, setA4Copies] = useState("12");
  const [notes, setNotes] = useState("");
  const [barcode, setBarcode] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);

  // Random, so it is generated after the page loads in the browser.
  useEffect(() => {
    setBarcode((current) => current || newBarcode());
  }, []);

  const barcodeValid = BARCODE_PATTERN.test(barcode);
  const priceNumber = Number(price);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const result = posActions.addProduct({
      name,
      serial: extraField.enabled ? serial : "",
      barcode,
      notes,
      currency,
      price: price.trim() === "" ? NaN : priceNumber,
      stock: stock.trim() === "" ? NaN : Number(stock),
      lowStockThreshold: lowStockThreshold.trim() === "" ? null : Number(lowStockThreshold),
    });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(`تم حفظ "${result.product.name}"`);
    setName("");
    setSerial("");
    setPrice("");
    setCurrency("import");
    setStock("");
    setLowStockThreshold("");
    setNotes("");
    setBarcode(newBarcode());
    nameRef.current?.focus();
  }

  function handlePrintCurrent() {
    if (!name.trim() || !barcodeValid) {
      toast.error("أدخل اسم المنتج ورقم باركود صحيحاً قبل الطباعة");
      return;
    }
    printLabel({ name: name.trim(), barcode });
  }

  function handlePrintA4() {
    if (!name.trim() || !barcodeValid) {
      toast.error("أدخل اسم المنتج ورقم باركود صحيحاً قبل الطباعة");
      return;
    }
    const copies = Number(a4Copies);
    printBarcodeA4({ name: name.trim(), barcode }, copies)
      .then(() => toast.success("تم تجهيز ملصقات A4 للطباعة"))
      .catch((error: unknown) =>
        toast.error(error instanceof Error ? error.message : "تعذرت طباعة ملصقات A4"),
      );
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6">
      <h1 className="text-3xl font-extrabold">إضافة منتجات وطباعة الباركود</h1>

      <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader>
            <CardTitle>بيانات المنتج</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="name">اسم المنتج</Label>
              <Input
                id="name"
                ref={nameRef}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: سماعة بلوتوث"
                autoComplete="off"
              />
            </div>
            {extraField.enabled && (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="serial">{extraField.label} (اختياري)</Label>
                <Input
                  id="serial"
                  dir="ltr"
                  className="text-end font-bold tabular-nums"
                  value={serial}
                  onChange={(e) => setSerial(e.target.value)}
                  autoComplete="off"
                />
              </div>
            )}
            <div className="space-y-2 sm:col-span-2">
              <p id="currency-label" className="text-sm font-medium leading-none">
                عملة المنتج
              </p>
              <div
                role="radiogroup"
                aria-labelledby="currency-label"
                className="grid grid-cols-2 gap-2"
              >
                {currencyOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={currency === option.value}
                    onClick={() => setCurrency(option.value)}
                    className={cn(
                      "rounded-lg border px-2 py-2.5 text-sm font-bold transition-colors",
                      currency === option.value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "bg-card hover:bg-accent",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="price">سعر البيع ({currencyUnit(currency)})</Label>
              <Input
                id="price"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                dir="ltr"
                className="text-end"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
              {currency === "import" && (
                <p
                  className="text-sm font-bold tabular-nums text-muted-foreground"
                  data-testid="form-final-price"
                >
                  السعر النهائي ({localCurrency.symbol}):{" "}
                  {exchangeRate > 0
                    ? money(finalPrice({ price: priceNumber || 0, currency }, exchangeRate) ?? 0)
                    : RATE_HINT}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="stock">الكمية المتوفرة</Label>
              <Input
                id="stock"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                dir="ltr"
                className="text-end"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="low-stock-threshold">حد التنبيه (اختياري)</Label>
              <Input
                id="low-stock-threshold"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                dir="ltr"
                className="text-end"
                placeholder="اتركه فارغاً لتعطيل التنبيه"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="notes">ملاحظات / مواصفات (اختياري)</Label>
              <Textarea
                id="notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="اللون، السعة، الضمان..."
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>الباركود</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="barcode">رقم الباركود</Label>
              <div className="flex gap-2">
                <Input
                  id="barcode"
                  dir="ltr"
                  inputMode="numeric"
                  className="text-center text-lg font-bold tracking-widest tabular-nums md:text-lg"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value.replace(/\D/g, ""))}
                  autoComplete="off"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                  aria-label="توليد رقم جديد"
                  onClick={() => setBarcode(newBarcode())}
                >
                  <RefreshCw aria-hidden />
                </Button>
              </div>
            </div>

            <div
              data-testid="label-preview"
              className="flex min-h-44 flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-card p-4 text-center"
            >
              <p className="max-w-full truncate text-sm font-semibold">{storeName}</p>
              {barcodeValid ? (
                <BarcodeImage value={barcode} />
              ) : (
                <p className="text-sm text-muted-foreground">أدخل رقماً من 4 إلى 14 خانة</p>
              )}
              <p className="max-w-full truncate font-semibold">{name.trim() || "اسم المنتج"}</p>
            </div>

            <div className="grid gap-2">
              <Button type="submit" size="lg">
                <Save aria-hidden />
                حفظ المنتج
              </Button>
              <Button type="button" size="lg" variant="outline" onClick={handlePrintCurrent}>
                <Printer aria-hidden />
                طباعة ملصق الباركود
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                مقاس الملصق 50 × 30 مم للطابعة الحرارية
              </p>
              <div className="space-y-2 border-t pt-4">
                <Label htmlFor="a4-copies">عدد نسخ المنتج الحالي على A4</Label>
                <Input
                  id="a4-copies"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="240"
                  step="1"
                  dir="ltr"
                  className="text-center font-bold"
                  value={a4Copies}
                  onChange={(event) => setA4Copies(event.target.value)}
                />
                <Button type="button" size="lg" variant="outline" onClick={handlePrintA4}>
                  <Printer aria-hidden />
                  طباعة ملصقات A4
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </form>

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle>المنتجات المضافة</CardTitle>
          <Badge variant="secondary">{products.length} منتج</Badge>
        </CardHeader>
        <CardContent>
          {products.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground">
              لا توجد منتجات بعد. أضف أول منتج من النموذج أعلاه.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-start">الباركود</TableHead>
                  <TableHead className="text-start">المنتج</TableHead>
                  {extraField.enabled && (
                    <TableHead className="text-start">{extraField.label}</TableHead>
                  )}
                  <TableHead className="text-start">السعر</TableHead>
                  <TableHead className="text-start">
                    السعر النهائي ({localCurrency.symbol})
                  </TableHead>
                  <TableHead className="text-start">الكمية</TableHead>
                  <TableHead className="text-start">حد التنبيه</TableHead>
                  <TableHead className="text-end">الإجراءات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((product) => {
                  const sdgPrice = finalPrice(product, exchangeRate);
                  return (
                    <TableRow key={product.id}>
                      <TableCell className="text-base font-bold tabular-nums">
                        {product.barcode}
                      </TableCell>
                      <TableCell>
                        <p className="font-semibold">{product.name}</p>
                        {product.notes && (
                          <p className="text-xs text-muted-foreground">{product.notes}</p>
                        )}
                      </TableCell>
                      {extraField.enabled && (
                        <TableCell className="font-bold tabular-nums" dir="ltr">
                          {product.serial || "—"}
                        </TableCell>
                      )}
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <EditableNumber
                            label={`سعر ${product.name}`}
                            masked={numbersHidden}
                            value={product.price}
                            onCommit={(price) => posActions.updateProduct(product.id, { price })}
                          />
                          <span className="text-sm font-bold text-muted-foreground">
                            {currencyUnit(product.currency)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-base font-bold tabular-nums text-primary">
                        {sdgPrice === null ? (
                          <span className="text-sm text-muted-foreground">{RATE_HINT}</span>
                        ) : (
                          money(sdgPrice)
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <EditableNumber
                            label={`كمية ${product.name}`}
                            value={product.stock}
                            onCommit={(stock) => posActions.updateProduct(product.id, { stock })}
                          />
                          {product.stock === 0 && <Badge variant="destructive">نفد</Badge>}
                        </div>
                      </TableCell>
                      <TableCell className="font-bold tabular-nums">
                        {product.lowStockThreshold ?? "—"}
                        {product.lowStockThreshold !== null &&
                          product.stock <= product.lowStockThreshold && (
                            <Badge variant="destructive" className="ms-2">تنبيه</Badge>
                          )}
                      </TableCell>
                      <TableCell className="text-end">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`طباعة ملصق ${product.name}`}
                          onClick={() => printLabel(product)}
                        >
                          <Printer aria-hidden />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive"
                          aria-label={`حذف منتج ${product.name}`}
                          title="حذف المنتج"
                          onClick={() => {
                            if (
                              !window.confirm(
                                `حذف المنتج «${product.name}» من المخزون؟ لن تُحذف مبيعاته السابقة.`,
                              )
                            )
                              return;
                            const result = posActions.deleteProduct(product.id);
                            if (result.ok) toast.success("تم حذف المنتج");
                            else toast.error(result.error);
                          }}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </main>
  );
}

function EditableNumber({
  value,
  label,
  onCommit,
  masked = false,
}: {
  value: number;
  label: string;
  onCommit: (value: number) => Result;
  masked?: boolean;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);

  function commit() {
    const next = Number(text);
    if (text.trim() === "" || next === value) {
      setText(String(value));
      return;
    }
    const result = onCommit(next);
    if (result.ok) {
      toast.success("تم تحديث المنتج");
    } else {
      toast.error(result.error);
      setText(String(value));
    }
  }

  if (masked) {
    return <span className="inline-block w-28 text-center text-base font-bold" aria-label={label}>****</span>;
  }

  return (
    <Input
      type="number"
      inputMode="decimal"
      min="0"
      step="any"
      dir="ltr"
      aria-label={label}
      className="h-9 w-28 text-end text-base tabular-nums md:text-base"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
