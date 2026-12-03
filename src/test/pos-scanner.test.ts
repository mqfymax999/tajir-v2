import { describe, expect, it } from "vitest";
import { confirmHandwrittenReading, createScanCooldown } from "@/lib/pos/scanner";

describe("continuous scanner", () => {
  it("blocks all additional readings for 1.5 seconds then accepts the same product again", () => {
    const accept = createScanCooldown();
    expect(accept("123456", 0)).toBe(true);
    expect(accept("654321", 1499)).toBe(false);
    expect(accept("123456", 1500)).toBe(true);
    expect(accept("123456", 2999)).toBe(false);
    expect(accept("123456", 3000)).toBe(true);
  });
  it("continues after an unregistered code and invalid frames do not consume cooldown", () => {
    const accept = createScanCooldown();
    expect(accept("bad", 0)).toBe(false);
    expect(accept("999999", 0)).toBe(true);
    expect(accept("123456", 1500)).toBe(true);
  });
  it("can confirm successive handwritten products including the same number", () => {
    expect(confirmHandwrittenReading("", "123456").confirmed).toBeNull();
    expect(confirmHandwrittenReading("123456", "123456").confirmed).toBe("123456");
    expect(confirmHandwrittenReading("", "123456").confirmed).toBeNull();
    expect(confirmHandwrittenReading("123456", "123456").confirmed).toBe("123456");
  });
});
