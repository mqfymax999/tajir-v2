import { Link2, Plus, RotateCcw, Settings as SettingsIcon, ShieldCheck } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { InstallAppButton } from "@/components/pos/InstallAppButton";
import { PREVIEW_SALE, ReceiptPreview } from "@/components/pos/ReceiptPreview";
import { DEFAULT_COLORS, DEFAULT_SETTINGS } from "@/lib/pos/config";
import { getSavedStoreUrl, resetActivation, saveStoreScriptUrl } from "@/lib/pos/license";
import { initializePosSync, posActions, usePosState } from "@/lib/pos/store";
import { APPS_SCRIPT_URL } from "@/lib/pos/endpoints";
import type { Settings, ThemeColors } from "@/lib/pos/types";

const COLOR_FIELDS: { key: keyof ThemeColors; label: string }[] = [
  { key: "primary", label: "اللون الأساسي (الشريط العلوي والأزرار)" },
  { key: "background", label: "لون الخلفية" },
  { key: "text", label: "لون الخطوط والنصوص" },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border p-4">
      <h3 className="text-base font-bold">{title}</h3>
      {children}
    </section>
  );
}

export function SettingsDialog() {
  const { settings } = usePosState();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Settings>(settings);
  const [newName, setNewName] = useState("");
  const [newSymbol, setNewSymbol] = useState("");
  const [versionClicks, setVersionClicks] = useState(0);
  const [developerStage, setDeveloperStage] = useState<"hidden" | "password" | "open">("hidden");
  const [developerPassword, setDeveloperPassword] = useState("");
  const [developerUrl, setDeveloperUrl] = useState("");
  const [developerError, setDeveloperError] = useState("");

  const selectedImport = draft.importCurrencies.find(
    (c) => c.symbol === draft.importCurrencySymbol,
  );

  function handleOpenChange(next: boolean) {
    if (next) {
      setDraft(settings);
      setNewName("");
      setNewSymbol("");
      setVersionClicks(0);
      setDeveloperStage("hidden");
      setDeveloperPassword("");
      setDeveloperError("");
    }
    setOpen(next);
  }

  function update(patch: Partial<Settings>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function addCurrency() {
    const name = newName.trim();
    const symbol = newSymbol.trim();
    if (!name || !symbol) {
      toast.error("اكتب اسم العملة الجديدة ورمزها");
      return;
    }
    if (draft.importCurrencies.some((c) => c.symbol === symbol)) {
      toast.error("هذا الرمز موجود في القائمة");
      return;
    }
    update({
      importCurrencies: [...draft.importCurrencies, { name, symbol }],
      importCurrencySymbol: symbol,
    });
    setNewName("");
    setNewSymbol("");
  }

  function revealDeveloperPassword() {
    const next = versionClicks + 1;
    if (next === 5) {
      setDeveloperStage("password");
      setVersionClicks(0);
      setDeveloperError("");
    } else {
      setVersionClicks(next);
    }
  }

  function unlockDeveloperSettings() {
    if (developerPassword !== "2026") {
      setDeveloperError("كلمة مرور المطور غير صحيحة");
      return;
    }
    setDeveloperUrl(getSavedStoreUrl() || APPS_SCRIPT_URL);
    setDeveloperPassword("");
    setDeveloperError("");
    setDeveloperStage("open");
  }

  function saveDeveloperUrl() {
    const result = saveStoreScriptUrl(developerUrl);
    if (!result.ok) {
      setDeveloperError(result.error);
      return;
    }
    setDeveloperError("");
    toast.success("تم حفظ رابط المتجر وبدأت المزامنة");
    void initializePosSync(true);
  }

  function handleResetActivation() {
    if (!window.confirm("إعادة ضبط التفعيل وإغلاق النظام على هذا الجهاز؟")) return;
    setOpen(false);
    resetActivation("تمت إعادة ضبط التفعيل. أدخل كود التفعيل للمتابعة.");
  }

  async function resizeLogo(file: File | undefined): Promise<string | null> {
    if (!file) return null;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 5_000_000) {
      toast.error("اختر صورة PNG أو JPEG أو WebP بحجم لا يتجاوز 5 ميجابايت");
      return null;
    }
    try {
      const source = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(file);
      });
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = () => reject(new Error("image failed"));
        element.src = source;
      });
      const scale = Math.min(1, 400 / image.naturalWidth, 180 / image.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas failed");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    } catch {
      toast.error("تعذر قراءة صورة الشعار");
      return null;
    }
  }

  async function handleStoreLogo(file: File | undefined) {
    const logo = await resizeLogo(file);
    if (!logo) return;
    setDraft((current) => ({ ...current, storeLogo: logo }));
    toast.success("تم تجهيز شعار المتجر؛ اضغط حفظ لتثبيته");
  }

  async function handleLogo(file: File | undefined) {
    const logo = await resizeLogo(file);
    if (!logo) return;
    setDraft((current) => ({ ...current, receipt: { ...current.receipt, logo } }));
    toast.success("تم تجهيز الشعار للمعاينة؛ اضغط حفظ لتثبيته");
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    const result = posActions.updateSettings(draft);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("تم حفظ إعدادات المتجر");
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          className="bg-primary-foreground/10 font-bold text-primary-foreground hover:bg-primary-foreground/20 hover:text-primary-foreground"
        >
          <SettingsIcon aria-hidden />
          إعدادات المتجر
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle className="text-xl font-extrabold">إعدادات المتجر</DialogTitle>
          <DialogDescription>
            تُطبَّق التغييرات على النظام كله بعد الضغط على "حفظ".
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Section title="اسم المتجر">
            <Label htmlFor="store-name" className="sr-only">
              اسم المتجر
            </Label>
            <Input
              id="store-name"
              value={draft.storeName}
              onChange={(e) => update({ storeName: e.target.value })}
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">
              يظهر في الشريط العلوي، وعلى ملصق الباركود، وفي فاتورة البيع.
            </p>
            <div className="space-y-3 border-t pt-3">
              <div className="space-y-2">
                <Label htmlFor="store-logo">شعار المتجر (Logo)</Label>
                <div className="flex flex-wrap items-center gap-3">
                  {draft.storeLogo && (
                    <img
                      src={draft.storeLogo}
                      alt="معاينة شعار المتجر"
                      className="size-12 shrink-0 rounded-full border object-cover"
                    />
                  )}
                  <Input
                    id="store-logo"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="max-w-xs"
                    onChange={(event) => void handleStoreLogo(event.target.files?.[0])}
                  />
                  {draft.storeLogo && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => update({ storeLogo: null })}
                    >
                      حذف الشعار
                    </Button>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-md bg-secondary/50 p-3">
                <Label htmlFor="show-header-logo">إظهار الشعار بجانب اسم المتجر في الشريط العلوي</Label>
                <Switch
                  id="show-header-logo"
                  dir="ltr"
                  checked={draft.showHeaderLogo}
                  onCheckedChange={(checked) => update({ showHeaderLogo: checked })}
                />
              </div>
            </div>
          </Section>

          <Section title="الألوان">
            <div className="grid gap-3 sm:grid-cols-3">
              {COLOR_FIELDS.map(({ key, label }) => (
                <div key={key} className="space-y-2">
                  <Label htmlFor={`color-${key}`}>{label}</Label>
                  <input
                    id={`color-${key}`}
                    type="color"
                    className="block h-11 w-full cursor-pointer rounded-md border border-input bg-card p-1"
                    value={draft.colors[key] ?? DEFAULT_COLORS[key]}
                    onChange={(e) => update({ colors: { ...draft.colors, [key]: e.target.value } })}
                  />
                </div>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => update({ colors: DEFAULT_SETTINGS.colors })}
            >
              <RotateCcw aria-hidden />
              استعادة الألوان الافتراضية
            </Button>
          </Section>

          <Section title="العملات">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="local-name">العملة المحلية الأساسية</Label>
                <Input
                  id="local-name"
                  value={draft.localCurrency.name}
                  onChange={(e) =>
                    update({ localCurrency: { ...draft.localCurrency, name: e.target.value } })
                  }
                  autoComplete="off"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="local-symbol">رمز العملة المحلية</Label>
                <Input
                  id="local-symbol"
                  value={draft.localCurrency.symbol}
                  onChange={(e) =>
                    update({ localCurrency: { ...draft.localCurrency, symbol: e.target.value } })
                  }
                  autoComplete="off"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="import-currency">عملة الاستيراد / الصرف</Label>
              <Select
                dir="rtl"
                value={draft.importCurrencySymbol}
                // The menu reports an empty value while its list is changing; keep the choice then.
                onValueChange={(importCurrencySymbol) => {
                  if (importCurrencySymbol) update({ importCurrencySymbol });
                }}
              >
                <SelectTrigger id="import-currency">
                  {/* Explicit text: a currency added a moment ago is not listed by the closed menu yet. */}
                  <SelectValue>
                    {selectedImport ? `${selectedImport.name} (${selectedImport.symbol})` : ""}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {draft.importCurrencies.map((currency) => (
                    <SelectItem key={currency.symbol} value={currency.symbol}>
                      {currency.name} ({currency.symbol})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_auto]">
              <div className="space-y-2">
                <Label htmlFor="new-currency-name">إضافة عملة جديدة</Label>
                <Input
                  id="new-currency-name"
                  placeholder="مثال: الريال السعودي"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  autoComplete="off"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-currency-symbol">رمز العملة الجديدة</Label>
                <Input
                  id="new-currency-symbol"
                  placeholder="SAR"
                  value={newSymbol}
                  onChange={(e) => setNewSymbol(e.target.value)}
                  autoComplete="off"
                />
              </div>
              <Button type="button" variant="outline" onClick={addCurrency}>
                <Plus aria-hidden />
                إضافة العملة
              </Button>
            </div>
          </Section>

          <Section title="الحقل الإضافي (السيريال / كود الضمان)">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <Label htmlFor="extra-enabled">إظهار هذا الحقل في النظام</Label>
              <Switch
                id="extra-enabled"
                dir="ltr"
                checked={draft.extraField.enabled}
                onCheckedChange={(enabled) =>
                  update({ extraField: { ...draft.extraField, enabled } })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="extra-label">اسم الحقل</Label>
              <Input
                id="extra-label"
                placeholder="مثال: كود الضمان"
                value={draft.extraField.label}
                onChange={(e) =>
                  update({ extraField: { ...draft.extraField, label: e.target.value } })
                }
                autoComplete="off"
              />
            </div>
          </Section>

          <Section title="ميزات الإصدار 2.0">
            <div className="grid gap-4 sm:grid-cols-3">
              {([
                {
                  key: "scannerEnabled",
                  label: "تفعيل ماسح الكاميرا وربط الموبايل كماسح",
                  description: "إظهار أدوات الكاميرا والموبايل في شاشة البيع",
                },
                {
                  key: "whatsappEnabled",
                  label: "تفعيل إرسال الفواتير عبر واتساب",
                  description: "إظهار هاتف الزبون وإرسال الفاتورة من نافذة الإيصال",
                },
                {
                  key: "quickSaleEnabled",
                  label: "تفعيل البيع السريع",
                  description: "إضافة صنف حر بالاسم والسعر دون خصم مخزون",
                },
              ] as const).map((feature) => (
                <div key={feature.key} className="flex items-start justify-between gap-3 rounded-md bg-secondary/50 p-3">
                  <div className="space-y-1">
                    <Label htmlFor={feature.key}>{feature.label}</Label>
                    <p className="text-xs leading-5 text-muted-foreground">{feature.description}</p>
                  </div>
                  <Switch
                    id={feature.key}
                    dir="ltr"
                    checked={draft[feature.key]}
                    onCheckedChange={(checked) => update({ [feature.key]: checked })}
                  />
                </div>
              ))}
            </div>
          </Section>

          <Section title="تخصيص الفاتورة">
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="receipt-logo">شعار المتجر</Label>
                  <Input
                    id="receipt-logo"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) => void handleLogo(event.target.files?.[0])}
                  />
                  {draft.receipt.logo && (
                    <div className="flex items-center gap-3 pt-1">
                      <img
                        src={draft.receipt.logo}
                        alt="معاينة شعار المتجر"
                        className="size-12 shrink-0 rounded-full border object-cover"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => update({ receipt: { ...draft.receipt, logo: null } })}
                      >
                        حذف الشعار
                      </Button>
                    </div>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="store-phone">رقم هاتف المتجر</Label>
                    <Input
                      id="store-phone"
                      dir="ltr"
                      className="text-end"
                      value={draft.receipt.phone}
                      onChange={(event) => update({ receipt: { ...draft.receipt, phone: event.target.value } })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="receipt-paper">مقاس ورق الطباعة</Label>
                    <Select
                      value={draft.receipt.paperSize}
                      onValueChange={(value) => {
                        if (value === "58mm" || value === "80mm" || value === "A4")
                          update({ receipt: { ...draft.receipt, paperSize: value } });
                      }}
                    >
                      <SelectTrigger id="receipt-paper"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="58mm">58mm</SelectItem>
                        <SelectItem value="80mm">80mm</SelectItem>
                        <SelectItem value="A4">A4</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="store-address">عنوان المتجر</Label>
                  <Input
                    id="store-address"
                    value={draft.receipt.address}
                    onChange={(event) => update({ receipt: { ...draft.receipt, address: event.target.value } })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="receipt-footer">شروط البيع أو الرسالة السفلية</Label>
                  <Textarea
                    id="receipt-footer"
                    rows={3}
                    maxLength={300}
                    value={draft.receipt.footer}
                    onChange={(event) => update({ receipt: { ...draft.receipt, footer: event.target.value } })}
                  />
                </div>
                <p className="text-xs leading-5 text-muted-foreground">
                  رقم الإيصال والتاريخ والأصناف والسيريال والإجمالي حقول ثابتة محمية، وتتعبأ تلقائياً من عملية البيع.
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-center text-sm font-bold">معاينة مصغرة حية</p>
                <ReceiptPreview sale={PREVIEW_SALE} settings={draft} />
              </div>
            </div>
          </Section>

          <Section title="دخول المالك عن بعد">
            <div className="space-y-2">
              <Label htmlFor="owner-pin-setting">رمز دخول المالك عن بعد (Owner PIN)</Label>
              <Input
                id="owner-pin-setting"
                inputMode="numeric"
                autoComplete="off"
                dir="ltr"
                maxLength={8}
                className="max-w-40 text-center text-lg font-extrabold tracking-widest"
                value={draft.ownerPin}
                onChange={(event) => update({ ownerPin: event.target.value.replace(/\D/g, "") })}
              />
              <p className="text-xs leading-5 text-muted-foreground">
                من 4 إلى 8 أرقام. يدخل به المالك أو الشريك إلى شاشة مراقبة المتجر من زر «دخول
                المالك عن بعد» في شاشة التفعيل.
              </p>
            </div>
          </Section>

          <Section title="تثبيت التطبيق">
            <InstallAppButton className="max-w-sm" />
          </Section>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit">حفظ</Button>
          </DialogFooter>
        </form>

        {developerStage !== "hidden" && (
          <section
            className="space-y-4 rounded-lg border border-primary/20 bg-secondary/50 p-4"
            aria-label="إعدادات المطور"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-primary" aria-hidden />
              <h3 className="font-bold">إعدادات المطور</h3>
            </div>
            {developerStage === "password" ? (
              <div className="space-y-2">
                <Label htmlFor="developer-password">كلمة مرور المطور</Label>
                <div className="flex gap-2">
                  <Input
                    id="developer-password"
                    type="password"
                    inputMode="numeric"
                    dir="ltr"
                    autoFocus
                    autoComplete="off"
                    value={developerPassword}
                    onChange={(event) => setDeveloperPassword(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        unlockDeveloperSettings();
                      }
                    }}
                  />
                  <Button type="button" onClick={unlockDeveloperSettings}>
                    دخول
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="developer-store-url">رابط Google Script الخاص بالمتجر</Label>
                  <div className="flex gap-2">
                    <Input
                      id="developer-store-url"
                      type="url"
                      dir="ltr"
                      className="text-start text-sm"
                      value={developerUrl}
                      onChange={(event) => setDeveloperUrl(event.target.value)}
                    />
                    <Button type="button" variant="outline" onClick={saveDeveloperUrl}>
                      <Link2 aria-hidden />
                      حفظ الرابط
                    </Button>
                  </div>
                </div>
                <Button type="button" variant="destructive" onClick={handleResetActivation}>
                  <RotateCcw aria-hidden />
                  إعادة ضبط التفعيل
                </Button>
              </div>
            )}
            {developerError && (
              <p role="alert" className="text-sm font-bold text-destructive">
                {developerError}
              </p>
            )}
          </section>
        )}

        <div className="text-center">
          <button
            type="button"
            className="cursor-default select-none text-xs text-muted-foreground"
            aria-label="إصدار النظام"
            onClick={revealDeveloperPassword}
          >
            v2.0.0
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
