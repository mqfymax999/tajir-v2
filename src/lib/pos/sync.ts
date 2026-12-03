// Browser-only transport. Local writes are immediate; durable queued requests run in order.
import type { PosState } from "./types";
import { decodeRemote, type RemoteRequest } from "./remote";
import { APPS_SCRIPT_URL } from "./endpoints";
import { getSavedStoreUrl } from "./license";

export { APPS_SCRIPT_URL } from "./endpoints";
const QUEUE_KEY = "pos-sheets-outbox-v1";
let queue: RemoteRequest[] | null = null;
let draining: Promise<void> | null = null;
let initialized = false;
let revision = 0;
type SyncStatus = "loading" | "syncing" | "synced" | "offline";
let status: SyncStatus = "loading";
const listeners = new Set<() => void>();
export const getSyncStatus = () => status;
export const getServerSyncStatus = (): SyncStatus => "loading";
export function subscribeSync(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function setStatus(next: SyncStatus) {
  status = next;
  listeners.forEach((l) => l());
}
function outbox(): RemoteRequest[] {
  if (queue) return queue;
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]");
    queue = Array.isArray(raw) ? (raw as RemoteRequest[]) : [];
  } catch {
    queue = [];
  }
  return queue;
}
function persist() {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(outbox()));
  } catch (e) {
    console.error("Could not save sync queue", e);
  }
}
function url() {
  const activatedStoreUrl = getSavedStoreUrl();
  if (activatedStoreUrl) return activatedStoreUrl;
  const override: unknown = import.meta.env["VITE_APPS_SCRIPT_URL"];
  return typeof override === "string" && override ? override : APPS_SCRIPT_URL;
}

export async function fetchRemoteRaw(target: string): Promise<unknown> {
  const response = await fetch(target, {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Sheets GET ${response.status}`);
  return (await response.json()) as unknown;
}

export async function fetchRemote(backup: PosState): Promise<PosState> {
  return decodeRemote(await fetchRemoteRaw(url()), backup);
}

function post(request: RemoteRequest) {
  return postRemoteTo(url(), request);
}

export async function postRemoteTo(target: string, request: RemoteRequest) {
  const response = await fetch(target, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Sheets POST ${response.status}`);
  const text = await response.text();
  if (text.trim()) {
    const result: unknown = JSON.parse(text);
    if (
      typeof result === "object" &&
      result !== null &&
      (("success" in result && result.success === false) ||
        ("ok" in result && result.ok === false) ||
        ("status" in result && result.status === "error") ||
        ("error" in result && result.error))
    ) {
      throw new Error("Sheets rejected the change");
    }
  }
}

export function flushRemote(): Promise<void> {
  if (draining) return draining;
  draining = Promise.resolve().then(async () => {
    try {
      if (outbox().length) setStatus("syncing");
      while (outbox().length) {
        const request = outbox()[0];
        if (!request) break;
        await post(request);
        outbox().shift();
        persist();
      }
      setStatus("synced");
    } catch (error) {
      setStatus("offline");
      console.error("Sheets sync failed; local backup retained", error);
    } finally {
      draining = null;
    }
  });
  return draining;
}

export function pushToRemote(...requests: RemoteRequest[]): void {
  revision++;
  outbox().push(...requests);
  persist();
  if (initialized) void flushRemote();
}

export async function initializeRemote(
  getState: () => PosState,
  apply: (state: PosState) => void,
  retry = false,
): Promise<void> {
  if (initialized && !retry) return;
  initialized = true;
  const startedAt = revision;
  const pendingAtStart = outbox().length > 0;
  try {
    setStatus("loading");
    const remote = await fetchRemote(getState());
    const current = getState();
    // Do not erase edits made offline or while the initial GET was in flight.
    if (pendingAtStart || revision !== startedAt) {
      const saleIds = new Set(current.sales.map((s) => s.receiptId ?? String(s.number)));
      apply({
        ...current,
        sales: [
          ...remote.sales.filter((s) => !saleIds.has(s.receiptId ?? String(s.number))),
          ...current.sales,
        ],
      });
    } else {
      apply({
        ...remote,
        cart: current.cart.flatMap((item) => {
          if (item.quickSale) return [item];
          const stock = remote.products.find((p) => p.id === item.productId)?.stock ?? 0;
          const quantity = Math.min(stock, item.quantity);
          return quantity > 0 ? [{ ...item, quantity }] : [];
        }),
      });
    }
    await flushRemote();
  } catch (error) {
    setStatus("offline");
    console.error("Sheets load failed; using local backup", error);
    if (outbox().length) await flushRemote();
  }
}

/**
 * The owner changes the rate, the lock and the message from another device. Only those
 * fields are adopted, and never while a local change is still waiting to be sent.
 */
export async function pollRemoteControl(
  getState: () => PosState,
  apply: (state: PosState) => void,
): Promise<void> {
  if (!initialized || draining || outbox().length) return;
  const startedAt = revision;
  try {
    const remote = await fetchRemote(getState());
    if (revision !== startedAt || outbox().length) return;
    const current = getState();
    const next: PosState = {
      ...current,
      exchangeRate: remote.exchangeRate,
      control: remote.control,
      settings: { ...current.settings, ownerPin: remote.settings.ownerPin },
    };
    const key = (s: PosState) => JSON.stringify([s.exchangeRate, s.control, s.settings.ownerPin]);
    if (key(next) !== key(current)) apply(next);
  } catch {
    // The next poll tries again; the header already reports a lost connection.
  }
}
