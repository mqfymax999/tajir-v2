import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEVICE_ID_STORAGE_KEY,
  LICENSE_STORAGE_KEY,
  STORE_URL_STORAGE_KEY,
} from "@/lib/pos/license";

const STORE_URL = "https://script.google.com/macros/s/store-test/exec";
const OTHER_STORE_URL = "https://script.google.com/macros/s/other-store/exec";

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function licenseResponse(body: unknown) {
  return vi.fn(
    async (_url: unknown, _init?: RequestInit) =>
      new Response(JSON.stringify(body), { status: 200 }),
  );
}

describe("Device activation", () => {
  it("generates one persistent device ID and sends the exact activation payload", async () => {
    const license = await import("@/lib/pos/license");
    license.initializeLicense();
    const deviceId = license.getLicenseSnapshot().deviceId;
    expect(deviceId).toMatch(/^[0-9a-f-]{36}$/);
    expect(localStorage.getItem(DEVICE_ID_STORAGE_KEY)).toBe(deviceId);

    const fetchMock = licenseResponse({ valid: true });
    vi.stubGlobal("fetch", fetchMock);
    const result = await license.activateLicense("LICENSE-123", STORE_URL);

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toContain("script.google.com");
    expect(init?.headers).toEqual({ "Content-Type": "text/plain;charset=utf-8" });
    expect(JSON.parse(String(init?.body))).toEqual({
      action: "activate",
      licenseKey: "LICENSE-123",
      deviceId,
    });
    expect(license.getLicenseSnapshot()).toMatchObject({
      status: "unlocked",
      licenseKey: "LICENSE-123",
      storeUrl: STORE_URL,
    });
    expect(localStorage.getItem(STORE_URL_STORAGE_KEY)).toBe(STORE_URL);
    expect(JSON.parse(localStorage.getItem(LICENSE_STORAGE_KEY) ?? "{}").licenseKey).toBe(
      "LICENSE-123",
    );

    license.initializeLicense();
    expect(license.getLicenseSnapshot().deviceId).toBe(deviceId);
  });

  it("shows the central server's rejection message without saving activation", async () => {
    vi.stubGlobal(
      "fetch",
      licenseResponse({ valid: false, message: "الترخيص مستخدم على جهاز آخر" }),
    );
    const license = await import("@/lib/pos/license");

    const result = await license.activateLicense("USED-KEY", STORE_URL);

    expect(result).toEqual({ ok: false, error: "الترخيص مستخدم على جهاز آخر" });
    expect(license.getLicenseSnapshot().status).toBe("locked");
    expect(localStorage.getItem(LICENSE_STORAGE_KEY)).toBeNull();
  });

  it("locks immediately on explicit verify rejection but preserves the device ID and store URL", async () => {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, "device-fixed");
    localStorage.setItem(STORE_URL_STORAGE_KEY, STORE_URL);
    localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify({ licenseKey: "REVOKED-KEY" }));
    vi.stubGlobal("fetch", licenseResponse({ valid: false, message: "تم إيقاف الترخيص" }));
    const license = await import("@/lib/pos/license");
    license.initializeLicense();

    await license.verifyLicense();

    expect(license.getLicenseSnapshot()).toMatchObject({
      status: "locked",
      deviceId: "device-fixed",
      message: "تم إيقاف الترخيص",
    });
    expect(localStorage.getItem(LICENSE_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(DEVICE_ID_STORAGE_KEY)).toBe("device-fixed");
    expect(localStorage.getItem(STORE_URL_STORAGE_KEY)).toBe(STORE_URL);
  });

  it("keeps an activated device open when background verification cannot connect", async () => {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, "device-fixed");
    localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify({ licenseKey: "VALID-KEY" }));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const license = await import("@/lib/pos/license");
    license.initializeLicense();

    await license.verifyLicense();

    expect(license.getLicenseSnapshot().status).toBe("unlocked");
    expect(localStorage.getItem(LICENSE_STORAGE_KEY)).not.toBeNull();
  });

  it("verifies an activated license with the same device ID", async () => {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, "device-fixed");
    localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify({ licenseKey: "VALID-KEY" }));
    const fetchMock = licenseResponse({ valid: true });
    vi.stubGlobal("fetch", fetchMock);
    const license = await import("@/lib/pos/license");
    license.initializeLicense();

    await license.verifyLicense();

    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(JSON.parse(String(init?.body))).toEqual({
      action: "verify",
      licenseKey: "VALID-KEY",
      deviceId: "device-fixed",
    });
    expect(license.getLicenseSnapshot().status).toBe("unlocked");
  });
});

describe("Developer store URL and reset", () => {
  it("accepts only HTTP(S) store URLs and saves a valid replacement", async () => {
    const license = await import("@/lib/pos/license");

    expect(license.saveStoreScriptUrl("not-a-url")).toEqual({
      ok: false,
      error: "أدخل رابط Google Script صحيحاً يبدأ بـ https://",
    });
    expect(license.saveStoreScriptUrl(OTHER_STORE_URL)).toEqual({ ok: true });
    expect(license.getSavedStoreUrl()).toBe(OTHER_STORE_URL);
  });

  it("reset removes activation without deleting the local POS backup", async () => {
    localStorage.setItem("pos-data-v1", JSON.stringify({ products: [{ id: "kept" }] }));
    localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify({ licenseKey: "VALID-KEY" }));
    const license = await import("@/lib/pos/license");
    license.initializeLicense();

    license.resetActivation("أعد التفعيل");

    expect(license.getLicenseSnapshot()).toMatchObject({
      status: "locked",
      message: "أعد التفعيل",
    });
    expect(localStorage.getItem(LICENSE_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem("pos-data-v1")).toContain("kept");
  });
});
