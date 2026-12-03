import { Copy, Fingerprint, KeyRound, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deactivateLicense, getLicenseSnapshot } from "@/lib/pos/license";
import {
  saveOwnerSession,
  sendOwnerChange,
  verifyBiometric,
  type OwnerSession,
  type OwnerSnapshot,
} from "@/lib/pos/owner-session";

export function OwnerLicenseSecurityDialog({
  session,
  remoteLicenseKey,
  onSessionChange,
  onSnapshotUpdate,
}: {
  session: OwnerSession;
  remoteLicenseKey?: string;
  onSessionChange: (next: OwnerSession) => void;
  onSnapshotUpdate: (snapshot: OwnerSnapshot) => void;
}) {
  const [open, setOpen] = useState(false);
  const [verified, setVerified] = useState(false);
  const [gatePin, setGatePin] = useState("");
  const [gateError, setGateError] = useState("");
  const [checkingBio, setCheckingBio] = useState(false);

  const [oldPin, setOldPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [pinVerifiedByBio, setPinVerifiedByBio] = useState(false);
  const [savingPin, setSavingPin] = useState(false);
  const [deactivating, setDeactivating] = useState(false);

  const licenseKey = remoteLicenseKey?.trim() || getLicenseSnapshot().licenseKey;

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setVerified(false);
      setGatePin("");
      setGateError("");
      setOldPin("");
      setNewPin("");
      setPinVerifiedByBio(false);
    }
  }

  function handleGatePin(event: FormEvent) {
    event.preventDefault();
    if (gatePin.trim() === session.pin) {
      setVerified(true);
      setGateError("");
    } else {
      setGateError("رمز دخول المالك غير صحيح");
    }
  }

  async function handleGateBiometric() {
    if (!session.biometricId) return;
    setGateError("");
    setCheckingBio(true);
    const ok = await verifyBiometric(session.biometricId);
    setCheckingBio(false);
    if (ok) setVerified(true);
    else setGateError("تعذر التحقق عبر البصمة / التعرف على الوجه");
  }

  async function copyText(value: string, label: string) {
    if (!value) {
      toast.error("لا توجد قيمة محفوظة للنسخ");
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`تم نسخ ${label}`);
    } catch {
      toast.error("تعذر النسخ من هذا المتصفح");
    }
  }

  async function handleDeactivate() {
    setDeactivating(true);
    const result = await deactivateLicense(licenseKey);
    setDeactivating(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("تم إلغاء تفعيل الجهاز الحالي");
  }

  async function handlePinBiometric() {
    if (!session.biometricId) return;
    setCheckingBio(true);
    const ok = await verifyBiometric(session.biometricId);
    setCheckingBio(false);
    if (ok) {
      setPinVerifiedByBio(true);
      toast.success("تم التحقق بنجاح؛ أدخل الرمز الجديد");
    } else {
      toast.error("تعذر التحقق عبر البصمة / التعرف على الوجه");
    }
  }

  async function handleChangePin(event: FormEvent) {
    event.preventDefault();
    const trimmedNew = newPin.trim();
    if (!pinVerifiedByBio && oldPin.trim() !== session.pin) {
      toast.error("الرمز القديم غير صحيح");
      return;
    }
    if (!/^\d{4,8}$/.test(trimmedNew)) {
      toast.error("أدخل رمزاً جديداً من 4 إلى 8 أرقام");
      return;
    }
    setSavingPin(true);
    const result = await sendOwnerChange(
      session,
      (fresh) => ({ settings: { ...fresh.settings, ownerPin: trimmedNew } }),
      false,
    );
    setSavingPin(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    const updatedSession = { ...session, pin: trimmedNew };
    saveOwnerSession(updatedSession);
    onSessionChange(updatedSession);
    onSnapshotUpdate(result.snapshot);
    setOldPin("");
    setNewPin("");
    setPinVerifiedByBio(false);
    toast.success("تم تحديث رمز دخول المالك");
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="w-full justify-center gap-2">
          <ShieldCheck className="size-4" aria-hidden />
          بيانات الرخصة والأمان
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>بيانات الرخصة والأمان</DialogTitle>
          <DialogDescription>
            {verified
              ? "بيانات التفعيل وتغيير رمز دخول المالك."
              : "تحقق برمز المالك أو البصمة / التعرف على الوجه للمتابعة."}
          </DialogDescription>
        </DialogHeader>

        {!verified ? (
          <div className="space-y-4">
            {session.biometricId && (
              <Button
                type="button"
                className="w-full gap-2"
                disabled={checkingBio}
                onClick={() => void handleGateBiometric()}
              >
                <Fingerprint className="size-4" aria-hidden />
                التحقق بالبصمة / التعرف على الوجه
              </Button>
            )}
            <form onSubmit={handleGatePin} className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="security-gate-pin">رمز دخول المالك</Label>
                <Input
                  id="security-gate-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  dir="ltr"
                  className="text-center font-extrabold tracking-widest"
                  value={gatePin}
                  onChange={(e) => setGatePin(e.target.value)}
                />
              </div>
              {gateError && (
                <p role="alert" className="text-sm font-bold text-destructive">
                  {gateError}
                </p>
              )}
              <Button type="submit" className="w-full">
                فتح
              </Button>
            </form>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs font-semibold text-muted-foreground">كود تفعيل النظام</p>
              <div className="flex items-center justify-between gap-2">
                <code className="break-all text-sm font-bold" dir="ltr">
                  {licenseKey || "غير مفعل على هذا الجهاز"}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!licenseKey}
                  onClick={() => void copyText(licenseKey, "كود التفعيل")}
                >
                  <Copy className="size-3.5" aria-hidden />
                  نسخ الكود
                </Button>
              </div>
            </div>

            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs font-semibold text-muted-foreground">رابط قاعدة البيانات</p>
              <div className="flex items-center justify-between gap-2">
                <code className="line-clamp-2 break-all text-xs font-medium" dir="ltr">
                  {session.storeUrl}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => void copyText(session.storeUrl, "رابط قاعدة البيانات")}
                >
                  <Copy className="size-3.5" aria-hidden />
                  نسخ الرابط
                </Button>
              </div>
            </div>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="destructive"
                  className="w-full"
                  disabled={deactivating}
                >
                  إلغاء تفعيل الجهاز الحالي
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader className="text-start sm:text-start">
                  <AlertDialogTitle>تأكيد إلغاء تفعيل الجهاز</AlertDialogTitle>
                  <AlertDialogDescription>
                    سيتم فك ارتباط هذا الجهاز من سيرفر التراخيص ومسح التفعيل المحلي. هل تريد
                    المتابعة؟
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>إلغاء</AlertDialogCancel>
                  <AlertDialogAction onClick={() => void handleDeactivate()}>
                    تأكيد إلغاء التفعيل
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>

            <form onSubmit={handleChangePin} className="space-y-3 border-t pt-4">
              <div className="flex items-center gap-2">
                <KeyRound className="size-4 text-primary" aria-hidden />
                <h3 className="text-sm font-bold">تغيير رمز دخول المالك</h3>
              </div>
              {!pinVerifiedByBio ? (
                <div className="space-y-2">
                  <Label htmlFor="old-owner-pin">الرمز القديم</Label>
                  <Input
                    id="old-owner-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    dir="ltr"
                    className="text-center font-bold tracking-widest"
                    value={oldPin}
                    onChange={(e) => setOldPin(e.target.value)}
                  />
                  {session.biometricId && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full gap-2"
                      disabled={checkingBio}
                      onClick={() => void handlePinBiometric()}
                    >
                      <Fingerprint className="size-4" aria-hidden />
                      التحقق بالبصمة / التعرف على الوجه بدلاً من الرمز القديم
                    </Button>
                  )}
                </div>
              ) : (
                <p className="rounded-md bg-secondary p-2 text-xs font-semibold">
                  تم التحقق عبر البصمة / التعرف على الوجه
                </p>
              )}
              <div className="space-y-2">
                <Label htmlFor="new-owner-pin">الرمز الجديد (4 إلى 8 أرقام)</Label>
                <Input
                  id="new-owner-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  dir="ltr"
                  className="text-center font-bold tracking-widest"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full" disabled={savingPin}>
                {savingPin ? "جارٍ الحفظ…" : "حفظ الرمز الجديد"}
              </Button>
            </form>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}