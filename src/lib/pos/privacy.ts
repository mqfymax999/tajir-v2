// Session-only privacy switch. It never changes stored or printed financial values.
import { useSyncExternalStore } from "react";

let hidden = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFinancialPrivacy(): boolean {
  return useSyncExternalStore(subscribe, () => hidden, () => false);
}

export function toggleFinancialPrivacy(): void {
  hidden = !hidden;
  listeners.forEach((listener) => listener());
}

export function privateMoney(value: number, symbol: string, hiddenValue: boolean): string {
  return hiddenValue ? "****" : `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${symbol}`;
}
