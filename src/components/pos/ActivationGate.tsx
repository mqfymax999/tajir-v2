import { KeyRound, LoaderCircle, LockKeyhole, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { APPS_SCRIPT_URL } from "@/lib/pos/endpoints";
import {
  activateLicense,
  getLicenseSnapshot,
  getServerLicenseSnapshot,
  initializeLicense,
  subscribeLicense,
  verifyLicense,
} from "@/lib/pos/license";
import { EMPTY_STATE } from "@/lib/pos/logic";
import { readOwnerSession, setOwnerMode } from "@/lib/pos/owner-session";
import { decodeRemote, settingsPayload } from "@/lib/pos/remote";
import { fetchRemoteRaw, postRemoteTo } from "@/lib/pos/sync";

export function ActivationGate({ children }: { children: ReactNode }) {
  const license = useSyncExternalStore(
    subscribeLicense,
    getLicenseSnapshot,
    getServerLicenseSnapshot,
  );
  const [licenseKey, setLicenseKey] = useState("");
  const [storeUrl, setStoreUrl] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    initializeLicense();
    // A phone that is only the owner's goes straight back to the owner screen.
    if (getLicenseSnapshot().status === "locked" && readOwnerSession()) setOwnerMode(true);
  }, []);

  useEffect(() => {
    setStoreUrl(license.storeUrl || APPS_SCRIPT_URL);
    if (license.message) setError(license.message);
  }, [license.storeUrl, license.message]);

  useEffect(() => {
    if (license.status === "unlocked") void verifyLicense();
  }, [license.status, license.licenseKey, license.deviceId]);

  if (license.status === "unlocked") return children;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const result = await activateLicense(licenseKey, storeUrl);
    if (result.ok) {
      const cleanKey = licenseKey.trim();
      const cleanUrl = storeUrl.trim();
      void (async () => {
        try {
          let state = EMPTY_STATE;
          try {
            state = decodeRemote(await fetchRemoteRaw(cleanUrl), EMPTY_STATE);
          } catch {
            // If initial read fails, still persist License_Key with default settings.
          }
          await postRemoteTo(
            cleanUrl,
            settingsPayload(
              { ...state.settings, licenseKey: cleanKey },
              state.exchangeRate,
              state.control,
            ),
          );
        } catch (err) {
          console.error("Could not save License_Key to Settings sheet", err);
        }
      })();
    }
    setLoading(false);
    if (!result.ok) setError(result.error);
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10">
      <div
        className="pointer-events-none absolute -top-32 size-96 rounded-full bg-primary/5"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-40 start-0 size-96 rounded-full bg-primary/5"
        aria-hidden
      />
      <Card className="relative w-full max-w-lg border-primary/15 shadow-xl">
        <CardHeader className="items-center space-y-4 pb-2 text-center">
          <span className="flex size-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
            <LockKeyhole className="size-8" aria-hidden />
          </span>
          <div className="space-y-2">
            <CardTitle className="text-2xl font-extrabold">
              <h1>تفعيل النظام</h1>
            </CardTitle>
            <p className="text-sm leading-6 text-muted-foreground">
              أدخل بيانات الترخيص ورابط قاعدة بيانات المتجر لبدء الاستخدام.
            </p>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="license-key">كود التفعيل (License Key)</Label>
              <div className="relative">
                <KeyRound
                  className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  id="license-key"
                  autoFocus
                  required
                  dir="ltr"
                  autoComplete="off"
                  className="h-12 ps-10 text-start font-bold"
                  placeholder="XXXX-XXXX-XXXX"
                  value={licenseKey}
                  onChange={(event) => setLicenseKey(event.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="store-script-url">رابط قاعدة بيانات المتجر (Google Script URL)</Label>
              <Input
                id="store-script-url"
                required
                type="url"
                dir="ltr"
                autoComplete="url"
                className="h-12 text-start text-sm"
                value={storeUrl}
                onChange={(event) => setStoreUrl(event.target.value)}
              />
            </div>

            <div className="rounded-lg bg-secondary p-3 text-start">
              <p className="text-xs font-semibold text-muted-foreground">معرف الجهاز (Device ID)</p>
              <code className="mt-1 block break-all text-xs font-bold" dir="ltr">
                {license.deviceId || "جارٍ توليد معرف الجهاز…"}
              </code>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg bg-destructive/10 p-3 text-sm font-bold text-destructive"
              >
                {error}
              </p>
            )}

            <Button type="submit" size="lg" className="h-13 w-full text-base" disabled={loading}>
              {loading ? (
                <LoaderCircle className="animate-spin" aria-hidden />
              ) : (
                <ShieldCheck aria-hidden />
              )}
              {loading ? "جارٍ التحقق من الترخيص…" : "تفعيل النظام"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-12 w-full text-base"
              onClick={() => setOwnerMode(true)}
            >
              دخول المالك عن بعد
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
