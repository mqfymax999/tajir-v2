// Browser-local device activation. No local data is initialized before this gate opens.
import { LICENSE_SERVER_URL } from "./endpoints";
import type { Result } from "./types";

export const DEVICE_ID_STORAGE_KEY = "pos-device-id-v1";
export const LICENSE_STORAGE_KEY = "pos-license-v1";
export const STORE_URL_STORAGE_KEY = "pos-store-script-url-v1";

export type LicenseSnapshot = {
  status: "locked" | "unlocked";
  deviceId: string;
  licenseKey: string;
  storeUrl: string;
  message: string;
};

type StoredLicense = { licenseKey: string; activatedAt: string };
type LicenseResponse = { valid: boolean; message: string };

const SERVER_SNAPSHOT: LicenseSnapshot = {
  status: "locked",
  deviceId: "",
  licenseKey: "",
  storeUrl: "",
  message: "",
};
const listeners = new Set<() => void>();
let cache: LicenseSnapshot | null = null;

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function getSavedStoreUrl(): string {
  try {
    return localStorage.getItem(STORE_URL_STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function validStoreUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function read(): LicenseSnapshot {
  if (cache) return cache;
  let deviceId = "";
  let licenseKey = "";
  try {
    deviceId = localStorage.getItem(DEVICE_ID_STORAGE_KEY) ?? "";
    if (!deviceId) {
      deviceId = crypto.randomUUID();
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId);
    }
    const raw = localStorage.getItem(LICENSE_STORAGE_KEY);
    if (raw) {
      const stored = JSON.parse(raw) as Partial<StoredLicense>;
      if (typeof stored.licenseKey === "string") licenseKey = stored.licenseKey.trim();
    }
  } catch {
    // A restricted browser can still use the activation form; a newly generated ID remains cached.
    if (!deviceId) deviceId = crypto.randomUUID();
  }
  cache = {
    status: licenseKey ? "unlocked" : "locked",
    deviceId,
    licenseKey,
    storeUrl: getSavedStoreUrl(),
    message: "",
  };
  return cache;
}

export function getLicenseSnapshot(): LicenseSnapshot {
  return read();
}

export function getServerLicenseSnapshot(): LicenseSnapshot {
  return SERVER_SNAPSHOT;
}

export function subscribeLicense(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (
      event.key !== DEVICE_ID_STORAGE_KEY &&
      event.key !== LICENSE_STORAGE_KEY &&
      event.key !== STORE_URL_STORAGE_KEY
    )
      return;
    cache = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function initializeLicense(): void {
  read();
  emit();
}

async function requestLicense(
  action: "activate" | "verify" | "deactivate",
  licenseKey: string,
  deviceId: string,
): Promise<LicenseResponse> {
  try {
    const response = await fetch(LICENSE_SERVER_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, licenseKey, deviceId }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error("License server unavailable");
    const raw: unknown = await response.json();
    if (typeof raw !== "object" || raw === null) throw new Error("Invalid license response");
    const record = raw as Record<string, unknown>;
    if (typeof record["valid"] !== "boolean") throw new Error("Invalid license response");
    const message =
      typeof record["message"] === "string"
        ? record["message"]
        : typeof record["error"] === "string"
          ? record["error"]
          : "";
    return { valid: record["valid"], message };
  } catch (error) {
    console.error("License request failed", error);
    throw new Error("تعذر الاتصال بسيرفر التراخيص. تحقق من الإنترنت وحاول مرة أخرى.");
  }
}

export async function activateLicense(
  licenseKeyInput: string,
  storeUrlInput: string,
): Promise<Result> {
  const licenseKey = licenseKeyInput.trim();
  const storeUrl = storeUrlInput.trim();
  if (!licenseKey) return { ok: false, error: "أدخل كود التفعيل" };
  if (!validStoreUrl(storeUrl)) {
    return { ok: false, error: "أدخل رابط Google Script صحيحاً يبدأ بـ https://" };
  }
  const { deviceId } = read();
  try {
    const result = await requestLicense("activate", licenseKey, deviceId);
    if (!result.valid) {
      return { ok: false, error: result.message || "كود التفعيل غير صالح لهذا الجهاز" };
    }
    localStorage.setItem(STORE_URL_STORAGE_KEY, storeUrl);
    localStorage.setItem(
      LICENSE_STORAGE_KEY,
      JSON.stringify({ licenseKey, activatedAt: new Date().toISOString() }),
    );
    cache = { status: "unlocked", deviceId, licenseKey, storeUrl, message: "" };
    emit();
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "تعذر الاتصال بسيرفر التراخيص. تحقق من الإنترنت وحاول مرة أخرى.",
    };
  }
}

/** A network failure keeps the activated local copy open; explicit rejection locks it. */
export async function verifyLicense(): Promise<void> {
  const current = read();
  if (current.status !== "unlocked") return;
  try {
    const result = await requestLicense("verify", current.licenseKey, current.deviceId);
    if (!result.valid) {
      resetActivation(result.message || "تم إيقاف هذا الترخيص. تواصل مع المطور.");
    }
  } catch {
    // requestLicense already logged the transport problem; keep the local POS available offline.
  }
}

export function saveStoreScriptUrl(value: string): Result {
  const storeUrl = value.trim();
  if (!validStoreUrl(storeUrl)) {
    return { ok: false, error: "أدخل رابط Google Script صحيحاً يبدأ بـ https://" };
  }
  try {
    localStorage.setItem(STORE_URL_STORAGE_KEY, storeUrl);
  } catch {
    return { ok: false, error: "تعذر حفظ الرابط في هذا المتصفح" };
  }
  cache = null;
  read();
  emit();
  return { ok: true };
}

export function resetActivation(message = ""): void {
  try {
    localStorage.removeItem(LICENSE_STORAGE_KEY);
  } catch {
    // The in-memory lock still applies for this session.
  }
  const current = read();
  cache = { ...current, status: "locked", licenseKey: "", message };
  emit();
}

export async function deactivateLicense(overrideKey?: string): Promise<Result> {
  const current = read();
  const key = (overrideKey ?? "").trim() || current.licenseKey;
  if (!key) {
    resetActivation();
    return { ok: true };
  }
  try {
    const result = await requestLicense("deactivate", key, current.deviceId);
    if (!result.valid && result.message) {
      return { ok: false, error: result.message };
    }
    resetActivation();
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "تعذر الاتصال بسيرفر التراخيص. تحقق من الإنترنت وحاول مرة أخرى.",
    };
  }
}
