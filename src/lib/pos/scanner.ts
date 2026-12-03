// Pure camera-scanner rules, kept separate from camera and text-recognition browser APIs.
export const SCAN_COOLDOWN_MS = 1500;

export type ScannerMode = "barcode" | "handwritten";

/** Aiming frame per mode, as fractions of the visible video area. */
export const SCAN_FRAME: Record<ScannerMode, { width: number; height: number }> = {
  barcode: { width: 0.9, height: 0.74 },
  handwritten: { width: 0.86, height: 0.4 },
};

/** The area analysed in handwritten mode: exactly the frame drawn over the video. */
export function scanCropBox(
  mode: ScannerMode,
  visibleWidth: number,
  visibleHeight: number,
): { width: number; height: number } {
  const frame = SCAN_FRAME[mode];
  return {
    width: Math.round(visibleWidth * frame.width),
    height: Math.round(visibleHeight * frame.height),
  };
}

/** One cooldown across both algorithms, including codes absent from inventory. */
export function createScanCooldown() {
  let lastAccepted = -Infinity;
  return (code: string, now: number) => {
    if (!/^\d{4,14}$/.test(code) || now - lastAccepted < SCAN_COOLDOWN_MS) return false;
    lastAccepted = now;
    return true;
  };
}

export function cleanHandwrittenDigits(value: string): string {
  const digits = value.replace(/\D/g, "");
  return /^\d{4,14}$/.test(digits) ? digits : "";
}

/** A handwritten number is accepted only after two identical, valid consecutive readings. */
export function confirmHandwrittenReading(
  previous: string,
  currentRaw: string,
): { previous: string; confirmed: string | null } {
  const current = cleanHandwrittenDigits(currentRaw);
  if (!current) return { previous: "", confirmed: null };
  return { previous: current, confirmed: previous === current ? current : null };
}
