// Browser side of the remote owner screen: the remembered session, its own Sheets transport
// (never the cashier's outbox or local data) and the optional fingerprint unlock.
import { EMPTY_STATE } from "./logic";
import { validStoreUrl } from "./license";
import { ownerPinMatches } from "./owner";
import { decodeRemote, ownerControlSupported, settingsPayload } from "./remote";
import { fetchRemoteRaw, postRemoteTo } from "./sync";
import type { OwnerControl, PosState, Result, Settings } from "./types";

export const OWNER_SESSION_KEY = "pos-owner-session-v1";

export type OwnerSession = { storeUrl: string; pin: string; biometricId: string | null };
export type OwnerSnapshot = { state: PosState; controlSupported: boolean };

export const CONTROL_UNSUPPORTED_ERROR =
  "قاعدة بيانات المتجر لم تحفظ هذا الأمر. حدّث ملف Google Script الخاص بالمتجر أولاً.";

export function readOwnerSession(): OwnerSession | null {
  try {
    const raw = JSON.parse(localStorage.getItem(OWNER_SESSION_KEY) ?? "null") as unknown;
    if (typeof raw !== "object" || raw === null) return null;
    const record = raw as Record<string, unknown>;
    const { storeUrl, pin, biometricId } = record;
    if (typeof storeUrl !== "string" || typeof pin !== "string") return null;
    return { storeUrl, pin, biometricId: typeof biometricId === "string" ? biometricId : null };
  } catch {
    return null;
  }
}

export function saveOwnerSession(session: OwnerSession): void {
  try {
    localStorage.setItem(OWNER_SESSION_KEY, JSON.stringify(session));
  } catch (error) {
    console.error("Could not remember the owner session", error);
  }
}

export function clearOwnerSession(): void {
  try {
    localStorage.removeItem(OWNER_SESSION_KEY);
  } catch {
    // Nothing was remembered in a browser that blocks storage.
  }
}

// Whether the owner screen replaces the activation lock screen (the link ?mode=owner opens it too).
let open = false;
const listeners = new Set<() => void>();
export const getOwnerMode = () => open;
export const getServerOwnerMode = () => false;
export function subscribeOwnerMode(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function setOwnerMode(next: boolean): void {
  open = next;
  listeners.forEach((listener) => listener());
}

export async function loadOwnerStore(storeUrl: string, backup: PosState): Promise<OwnerSnapshot> {
  const raw = await fetchRemoteRaw(storeUrl);
  return { state: decodeRemote(raw, backup), controlSupported: ownerControlSupported(raw) };
}

export async function ownerLogin(
  storeUrlInput: string,
  pinInput: string,
): Promise<Result<{ session: OwnerSession; snapshot: OwnerSnapshot }>> {
  const storeUrl = storeUrlInput.trim();
  const pin = pinInput.trim();
  if (!validStoreUrl(storeUrl))
    return { ok: false, error: "أدخل رابط Google Script صحيحاً يبدأ بـ https://" };
  if (!pin) return { ok: false, error: "أدخل رمز دخول المالك" };
  let snapshot: OwnerSnapshot;
  try {
    snapshot = await loadOwnerStore(storeUrl, EMPTY_STATE);
  } catch (error) {
    console.error("Owner login could not reach the store", error);
    return { ok: false, error: "تعذر الاتصال بقاعدة بيانات المتجر. تحقق من الرابط والإنترنت." };
  }
  if (!ownerPinMatches(snapshot.state.settings, pin))
    return { ok: false, error: "رمز دخول المالك غير صحيح" };
  const session = { storeUrl, pin, biometricId: readOwnerSession()?.biometricId ?? null };
  saveOwnerSession(session);
  return { ok: true, session, snapshot };
}

/**
 * Applies one owner command on top of the store's latest settings, then reads the sheet back.
 * `needsControl` commands (lock, message) fail loudly when the sheet does not keep them.
 */
export async function sendOwnerChange(
  session: OwnerSession,
  change: (state: PosState) => {
    exchangeRate?: number;
    control?: OwnerControl;
    settings?: Settings;
  },
  needsControl: boolean,
): Promise<Result<{ snapshot: OwnerSnapshot }>> {
  try {
    const fresh = await loadOwnerStore(session.storeUrl, EMPTY_STATE);
    const patch = change(fresh.state);
    const exchangeRate = patch.exchangeRate ?? fresh.state.exchangeRate;
    const control = patch.control ?? fresh.state.control;
    const settings = patch.settings ?? fresh.state.settings;
    await postRemoteTo(
      session.storeUrl,
      settingsPayload(settings, exchangeRate, control),
    );
    const snapshot = await loadOwnerStore(session.storeUrl, EMPTY_STATE);
    const kept =
      snapshot.state.exchangeRate === exchangeRate &&
      (!needsControl ||
        (snapshot.state.control.locked === control.locked &&
          snapshot.state.control.message?.id === control.message?.id));
    return kept ? { ok: true, snapshot } : { ok: false, error: CONTROL_UNSUPPORTED_ERROR };
  } catch (error) {
    console.error("Owner command failed", error);
    return { ok: false, error: "تعذر إرسال الأمر. تحقق من الإنترنت وحاول مرة أخرى." };
  }
}

// --- Fingerprint / face unlock. The credential never leaves the device: it only replaces
// typing the PIN to open the remembered session on this phone.

function toBase64(buffer: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)));
}
function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function biometricAvailable(): Promise<boolean> {
  try {
    return (
      typeof PublicKeyCredential !== "undefined" &&
      (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    );
  } catch {
    return false;
  }
}

/** Registers this device's fingerprint; resolves to the credential id, or null when refused. */
export async function enrollBiometric(storeName: string): Promise<string | null> {
  try {
    const credential = await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: storeName },
        user: {
          id: crypto.getRandomValues(new Uint8Array(16)),
          name: "owner",
          displayName: `مالك ${storeName}`,
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" },
        timeout: 60000,
      },
    });
    return credential instanceof PublicKeyCredential ? toBase64(credential.rawId) : null;
  } catch (error) {
    console.error("Fingerprint enrolment failed", error);
    return null;
  }
}

export async function verifyBiometric(credentialId: string): Promise<boolean> {
  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: "public-key", id: fromBase64(credentialId) }],
        userVerification: "required",
        timeout: 60000,
      },
    });
    return assertion !== null;
  } catch (error) {
    console.error("Fingerprint check failed", error);
    return false;
  }
}
