// Remote owner screen: monitors the store's sheet and sends rate, message and lock commands.
// It never touches the cashier's local data on this device.
import { Fingerprint, LoaderCircle, LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { InstallAppButton } from "@/components/pos/InstallAppButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime, formatMoney } from "@/lib/pos/config";
import { APPS_SCRIPT_URL } from "@/lib/pos/endpoints";
import {
  EMPTY_STATE,
  importCurrency,
  recordRateChange,
  summarizeSales,
  validateExchangeRate,
} from "@/lib/pos/logic";
import {
  OWNER_PERIOD_LABELS,
  auditTrail,
  newSaleIds,
  ownerPinMatches,
  periodRange,
  type OwnerPeriod,
} from "@/lib/pos/owner";
import {
  biometricAvailable,
  clearOwnerSession,
  enrollBiometric,
  loadOwnerStore,
  ownerLogin,
  readOwnerSession,
  saveOwnerSession,
  sendOwnerChange,
  setOwnerMode,
  verifyBiometric,
  type OwnerSession,
  type OwnerSnapshot,
} from "@/lib/pos/owner-session";
import { dayRange, salesReportText, whatsappTextUrl } from "@/lib/pos/report";
import { playSaleChime } from "@/lib/pos/sound";
import type { OwnerControl, PosState } from "@/lib/pos/types";
import { cn } from "@/lib/utils";

const REFRESH_MS = 30_000;
const PERIODS: OwnerPeriod[] = ["today", "yesterday", "month"];

/** Leaves owner mode; the link ?mode=owner would reopen it, so that link is dropped too. */
function leaveOwnerMode() {
  setOwnerMode(false);
  if (new URLSearchParams(window.location.search).get("mode") === "owner")
    window.location.replace("/");
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <Card className="w-full max-w-lg border-primary/15 shadow-xl">{children}</Card>
    </main>
  );
}

export function OwnerApp() {
  // undefined until the remembered session has been read in the browser.
  const [session, setSession] = useState<OwnerSession | null | undefined>(undefined);
  const [unlocked, setUnlocked] = useState(false);
  const [initial, setInitial] = useState<OwnerSnapshot | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const saved = readOwnerSession();
    setSession(saved);
    setUnlocked(saved !== null && saved.biometricId === null);
  }, []);

  const logout = useCallback((message = "") => {
    clearOwnerSession();
    setSession(null);
    setUnlocked(false);
    setInitial(null);
    setNotice(message);
  }, []);

  if (session === undefined) {
    return (
      <Shell>
        <CardContent className="py-10 text-center text-muted-foreground">جارٍ التحميل…</CardContent>
      </Shell>
    );
  }
  if (!session) {
    return (
      <OwnerLogin
        notice={notice}
        onLogin={(next, snapshot) => {
          setNotice("");
          setInitial(snapshot);
          setSession(next);
          setUnlocked(true);
        }}
      />
    );
  }
  if (!unlocked)
    return <OwnerUnlock session={session} onUnlock={() => setUnlocked(true)} onLogout={logout} />;
  return (
    <OwnerDashboard
      session={session}
      initial={initial}
      onSessionChange={setSession}
      onLogout={logout}
    />
  );
}

function OwnerLogin({
  notice,
  onLogin,
}: {
  notice: string;
  onLogin: (session: OwnerSession, snapshot: OwnerSnapshot) => void;
}) {
  const [storeUrl, setStoreUrl] = useState(APPS_SCRIPT_URL);
  const [pin, setPin] = useState("");
  const [error, setError] = useState(notice);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const result = await ownerLogin(storeUrl, pin);
    setLoading(false);
    if (result.ok) onLogin(result.session, result.snapshot);
    else setError(result.error);
  }

  return (
    <Shell>
      <CardHeader className="space-y-2 text-center">
        <CardTitle className="text-2xl font-extrabold">
          <h1>دخول المالك عن بعد</h1>
        </CardTitle>
        <p className="text-sm leading-6 text-muted-foreground">
          أدخل رابط قاعدة بيانات المتجر ورمز المالك مرة واحدة، ويتذكرهما هذا الجهاز بعد ذلك.
        </p>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="owner-store-url">رابط قاعدة بيانات المتجر (Google Script URL)</Label>
            <Input
              id="owner-store-url"
              required
              type="url"
              dir="ltr"
              className="h-12 text-start text-sm"
              value={storeUrl}
              onChange={(event) => setStoreUrl(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="owner-pin">رمز دخول المالك (Owner PIN)</Label>
            <Input
              id="owner-pin"
              required
              type="password"
              inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              className="h-12 text-center text-xl font-extrabold tracking-widest"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
            />
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-lg bg-destructive/10 p-3 text-sm font-bold text-destructive"
            >
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="h-12 w-full text-base" disabled={loading}>
            {loading && <LoaderCircle className="animate-spin" aria-hidden />}
            {loading ? "جارٍ التحقق…" : "دخول"}
          </Button>
          <Button type="button" variant="ghost" className="w-full" onClick={leaveOwnerMode}>
            العودة إلى شاشة التفعيل
          </Button>
        </form>
      </CardContent>
    </Shell>
  );
}

function OwnerUnlock({
  session,
  onUnlock,
  onLogout,
}: {
  session: OwnerSession;
  onUnlock: () => void;
  onLogout: () => void;
}) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  async function unlockWithFingerprint() {
    if (!session.biometricId) return;
    setError("");
    setChecking(true);
    const ok = await verifyBiometric(session.biometricId);
    setChecking(false);
    if (ok) onUnlock();
    else setError("تعذر التحقق بالبصمة. حاول مرة أخرى أو أدخل رمز المالك.");
  }

  function handlePin(event: FormEvent) {
    event.preventDefault();
    if (pin.trim() === session.pin) onUnlock();
    else setError("رمز دخول المالك غير صحيح");
  }

  return (
    <Shell>
      <CardHeader className="items-center space-y-3 text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
          <LockKeyhole className="size-7" aria-hidden />
        </span>
        <CardTitle className="text-2xl font-extrabold">
          <h1>شاشة المالك مقفلة</h1>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <Button
          type="button"
          size="lg"
          className="h-12 w-full text-base"
          disabled={checking}
          onClick={() => void unlockWithFingerprint()}
        >
          <Fingerprint aria-hidden />
          الدخول بالبصمة
        </Button>
        <form onSubmit={handlePin} className="space-y-2">
          <Label htmlFor="owner-unlock-pin">أو أدخل رمز دخول المالك</Label>
          <div className="flex gap-2">
            <Input
              id="owner-unlock-pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              className="text-center font-extrabold tracking-widest"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
            />
            <Button type="submit" variant="outline">
              دخول
            </Button>
          </div>
        </form>
        {error && (
          <p role="alert" className="text-sm font-bold text-destructive">
            {error}
          </p>
        )}
        <Button type="button" variant="ghost" className="w-full" onClick={() => onLogout()}>
          تسجيل الخروج من هذا الجهاز
        </Button>
      </CardContent>
    </Shell>
  );
}

function OwnerDashboard({
  session,
  initial,
  onSessionChange,
  onLogout,
}: {
  session: OwnerSession;
  initial: OwnerSnapshot | null;
  onSessionChange: (session: OwnerSession) => void;
  onLogout: (message?: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<OwnerSnapshot | null>(initial);
  const [updatedAt, setUpdatedAt] = useState<string | null>(
    initial ? new Date().toISOString() : null,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [offline, setOffline] = useState(false);
  const [period, setPeriod] = useState<OwnerPeriod>("today");
  const [rateText, setRateText] = useState<string | null>(null);
  const [messageText, setMessageText] = useState("");
  const [busy, setBusy] = useState(false);
  const [canUseBiometric, setCanUseBiometric] = useState(false);
  const stateRef = useRef<PosState>(initial?.state ?? EMPTY_STATE);
  const knownSales = useRef<Set<string> | null>(
    initial ? new Set(initial.state.sales.map((sale) => sale.id)) : null,
  );
  const loading = useRef(false);

  const accept = useCallback((next: OwnerSnapshot) => {
    const known = knownSales.current;
    if (known && newSaleIds(known, next.state.sales).length > 0) {
      playSaleChime();
      toast.success("تم تسجيل عملية بيع جديدة");
    }
    knownSales.current = new Set(next.state.sales.map((sale) => sale.id));
    stateRef.current = next.state;
    setSnapshot(next);
    setUpdatedAt(new Date().toISOString());
    setOffline(false);
  }, []);

  const refresh = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    setRefreshing(true);
    try {
      const next = await loadOwnerStore(session.storeUrl, stateRef.current);
      if (!ownerPinMatches(next.state.settings, session.pin)) {
        onLogout("تم تغيير رمز دخول المالك. أدخل الرمز الجديد.");
        return;
      }
      accept(next);
    } catch (error) {
      console.error("Owner refresh failed", error);
      setOffline(true);
    } finally {
      loading.current = false;
      setRefreshing(false);
    }
  }, [accept, onLogout, session.pin, session.storeUrl]);

  // Refreshes every 30 s, and only while the screen is on and this page is in front.
  useEffect(() => {
    let timer: number | undefined;
    const stop = () => {
      if (timer !== undefined) window.clearInterval(timer);
      timer = undefined;
    };
    const start = () => {
      stop();
      if (document.visibilityState !== "visible") return;
      void refresh();
      timer = window.setInterval(() => void refresh(), REFRESH_MS);
    };
    document.addEventListener("visibilitychange", start);
    start();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", start);
    };
  }, [refresh]);

  useEffect(() => {
    void biometricAvailable().then(setCanUseBiometric);
  }, []);

  async function command(
    change: (state: PosState) => { exchangeRate?: number; control?: OwnerControl },
    needsControl: boolean,
    done: string,
  ): Promise<boolean> {
    setBusy(true);
    const result = await sendOwnerChange(session, change, needsControl);
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return false;
    }
    accept(result.snapshot);
    toast.success(done);
    return true;
  }

  if (!snapshot) {
    return (
      <Shell>
        <CardContent className="space-y-4 py-10 text-center">
          <p className="text-muted-foreground">
            {offline ? "تعذر الاتصال بقاعدة بيانات المتجر." : "جارٍ جلب بيانات المتجر…"}
          </p>
          {offline && (
            <Button type="button" onClick={() => void refresh()}>
              تحديث الآن
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={() => onLogout()}>
            تسجيل الخروج
          </Button>
        </CardContent>
      </Shell>
    );
  }

  const { state, controlSupported } = snapshot;
  const { settings, control } = state;
  const money = (value: number) => formatMoney(value, settings.localCurrency.symbol);
  const now = new Date();
  const range = periodRange(period, now);
  const totals = summarizeSales(state.sales, range.from, range.to);
  const trail = auditTrail(state.sales, control, settings);
  const summary = () => salesReportText(state.sales, settings, dayRange(new Date()), "ملخص اليوم");

  async function saveRate() {
    const rate = rateText === null || rateText.trim() === "" ? NaN : Number(rateText);
    if (Number.isNaN(rate) || validateExchangeRate(rate)) {
      toast.error("أدخل سعر صرف صحيحاً");
      return;
    }
    const sent = await command(
      (fresh) => ({
        exchangeRate: rate,
        control: {
          ...fresh.control,
          audit: recordRateChange(fresh.control.audit, {
            at: new Date().toISOString(),
            from: fresh.exchangeRate,
            to: rate,
            by: "owner",
          }),
        },
      }),
      false,
      "تم تحديث سعر الصرف، وسيظهر في الكاشير خلال نصف دقيقة",
    );
    if (sent) setRateText(null);
  }

  async function sendMessage() {
    const text = messageText.trim();
    if (!text) {
      toast.error("اكتب نص التنبيه");
      return;
    }
    const sent = await command(
      (fresh) => ({
        control: {
          ...fresh.control,
          message: { id: crypto.randomUUID(), text, sentAt: new Date().toISOString() },
        },
      }),
      true,
      "تم إرسال التنبيه إلى شاشة الكاشير",
    );
    if (sent) setMessageText("");
  }

  async function shareSummary() {
    const text = summary();
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      toast.success("تم نسخ ملخص اليوم");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error("تعذرت المشاركة من هذا المتصفح");
    }
  }

  async function toggleBiometric() {
    if (session.biometricId) {
      const next = { ...session, biometricId: null };
      saveOwnerSession(next);
      onSessionChange(next);
      toast.success("تم إيقاف الدخول بالبصمة");
      return;
    }
    const biometricId = await enrollBiometric(settings.storeName);
    if (!biometricId) {
      toast.error("تعذر تفعيل البصمة على هذا الجهاز. يبقى الدخول برمز المالك.");
      return;
    }
    const next = { ...session, biometricId };
    saveOwnerSession(next);
    onSessionChange(next);
    toast.success("تم تفعيل الدخول بالبصمة");
  }

  return (
    <div className="min-h-screen bg-background pb-10">
      <header className="sticky top-0 z-40 bg-primary text-primary-foreground shadow-md">
        <div className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold leading-tight">{settings.storeName}</h1>
            <p role="status" className="text-xs text-primary-foreground/80">
              {offline
                ? "تعذر الاتصال — تظهر آخر بيانات محفوظة"
                : updatedAt
                  ? `شاشة المالك — آخر تحديث ${formatDateTime(updatedAt)}`
                  : "شاشة المالك"}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            className="shrink-0 bg-primary-foreground/10 font-bold text-primary-foreground hover:bg-primary-foreground/20 hover:text-primary-foreground"
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            {refreshing ? "جارٍ التحديث…" : "تحديث الآن"}
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-4">
        <Card>
          <CardHeader className="space-y-3">
            <CardTitle className="text-lg">
              <h2>المبيعات</h2>
            </CardTitle>
            <div
              role="group"
              aria-label="الفترة"
              className="grid grid-cols-3 gap-1 rounded-lg bg-secondary p-1"
            >
              {PERIODS.map((key) => (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant={period === key ? "default" : "ghost"}
                  aria-pressed={period === key}
                  onClick={() => setPeriod(key)}
                >
                  {OWNER_PERIOD_LABELS[key]}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border p-3">
                <dt className="text-sm text-muted-foreground">إجمالي النقدي (كاش)</dt>
                <dd className="text-xl font-extrabold tabular-nums" data-testid="owner-cash">
                  {money(totals.cash)}
                </dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-sm text-muted-foreground">إجمالي التحويلات (بنكك)</dt>
                <dd className="text-xl font-extrabold tabular-nums" data-testid="owner-bankak">
                  {money(totals.bankak)}
                </dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-sm text-muted-foreground">عدد الفواتير</dt>
                <dd className="text-xl font-extrabold tabular-nums" data-testid="owner-count">
                  {totals.count}
                </dd>
              </div>
              <div className="rounded-lg bg-secondary p-3">
                <dt className="text-sm text-muted-foreground">الإجمالي الكلي</dt>
                <dd className="text-xl font-extrabold tabular-nums text-primary">
                  {money(totals.total)}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              <h2>التحكم عن بعد</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {!controlSupported && (
              <p className="rounded-lg bg-secondary p-3 text-sm leading-6">
                قاعدة بيانات المتجر الحالية تحفظ سعر الصرف فقط. القفل والتنبيه وسجل سعر الصرف
                تعمل بعد تحديث ملف Google Script الخاص بالمتجر.
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="owner-rate">
                سعر صرف {importCurrency(settings).name} ({settings.localCurrency.name})
              </Label>
              <div className="flex gap-2">
                <Input
                  id="owner-rate"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  dir="ltr"
                  className="text-center text-lg font-extrabold tabular-nums"
                  value={rateText ?? (state.exchangeRate ? String(state.exchangeRate) : "")}
                  onChange={(event) => setRateText(event.target.value)}
                />
                <Button
                  type="button"
                  disabled={busy || rateText === null}
                  onClick={() => void saveRate()}
                >
                  حفظ سعر الصرف
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="owner-message">رسالة تنبيه فورية للكاشير</Label>
              <Textarea
                id="owner-message"
                rows={2}
                maxLength={300}
                value={messageText}
                onChange={(event) => setMessageText(event.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={busy}
                onClick={() => void sendMessage()}
              >
                إرسال التنبيه
              </Button>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-bold" data-testid="owner-lock-state">
                حالة شاشة الكاشير: {control.locked ? "مقفلة" : "مفتوحة"}
              </p>
              <Button
                type="button"
                variant={control.locked ? "default" : "destructive"}
                className="w-full"
                disabled={busy}
                onClick={() =>
                  void command(
                    (fresh) => ({ control: { ...fresh.control, locked: !control.locked } }),
                    true,
                    control.locked ? "تمت إعادة فتح شاشة الكاشير" : "تم قفل شاشة الكاشير",
                  )
                }
              >
                {control.locked ? "إعادة فتح شاشة الكاشير" : "قفل شاشة الكاشير عن بعد"}
              </Button>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <Button type="button" variant="outline" onClick={() => void shareSummary()}>
                مشاركة ملخص اليوم
              </Button>
              <Button type="button" variant="outline" asChild>
                <a href={whatsappTextUrl(summary())}>إرسال الملخص عبر واتساب</a>
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              <h2>سجل الرقابة</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {trail.length === 0 ? (
              <p className="py-4 text-center text-muted-foreground">
                لا توجد عمليات بيع سريع أو تعديلات على سعر الصرف.
              </p>
            ) : (
              <ul className="divide-y">
                {trail.slice(0, 40).map((row) => (
                  <li key={row.key} className="space-y-1 py-3">
                    <p className="font-bold leading-6">{row.text}</p>
                    <p
                      className={cn(
                        "text-xs",
                        row.kind === "quick" ? "text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {row.kind === "quick" ? "بيع سريع" : "سعر الصرف"} — {formatDateTime(row.at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              <h2>هذا الجهاز</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {canUseBiometric || session.biometricId ? (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => void toggleBiometric()}
              >
                {session.biometricId ? "إيقاف الدخول بالبصمة" : "تفعيل الدخول بالبصمة"}
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">
                هذا الجهاز لا يدعم الدخول بالبصمة، ويبقى الدخول برمز المالك.
              </p>
            )}
            <InstallAppButton />
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={() => {
                onLogout();
                leaveOwnerMode();
              }}
            >
              تسجيل الخروج
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
