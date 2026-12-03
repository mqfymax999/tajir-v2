import { describe, expect, it } from "vitest";
import { normalizeWhatsappPhone } from "@/lib/pos/logic";

describe("whatsapp phone", () => {
  it("turns a local Sudanese number into 249 without zero or plus", () => {
    expect(normalizeWhatsappPhone("0912345678")).toBe("249912345678");
    expect(normalizeWhatsappPhone("+249 912 345 678")).toBe("249912345678");
    expect(normalizeWhatsappPhone("00249912345678")).toBe("249912345678");
  });
});
