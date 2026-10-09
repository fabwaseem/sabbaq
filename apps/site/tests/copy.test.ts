import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getCopy, getFormCopy } from "@/lib/copy";

function sha(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

describe("verbatim copy", () => {
  it("matches the kit byte for byte", () => {
    expect(sha("src/content/copy.json")).toBe("f8fd4fe081c09b8c08f780149cd9e4f58901834c67c71bad2a3210c941f4204f");
    expect(sha("src/content/copy.overrides.json")).toBe("ce424f8e354247407cb517ed1e4f478f5e9b243815233d725536b94a455a3db4");
    expect(sha("src/content/form.copy.json")).toBe("ec7c59a28153b155b25685fde3489ddd2a8aaca5851954120d78fb9fce1913f5");
  });

  it("renders overrides and form copy", () => {
    const en = getCopy("en");
    const ar = getCopy("ar");
    expect(en.nav_cta).toBe("Book a call");
    expect(en.cta1).toBe("Book a call");
    expect(en.offer).toContain("Free 14-day trial");
    expect(en.offer).toContain("AED 1,490/month");
    expect(en.f1_chip).toBe("0:01");
    expect(String(en.s3 && (en.s3 as { lede: string }).lede)).toContain("75-second");
    expect((en.s3 as { dur: string }).dur).toBe("1:15");
    expect((en.s2 as { steps: string[][] }).steps[0][1]).toContain("about 1–2 seconds");
    expect((en.s4 as { btn: string }).btn).toBe("Start with a call");
    expect((en.s4 as { tier: string }).tier).toBe("Growth · founding price");
    expect((en.foot as { l1: string[] }).l1[2]).toBe("Pricing · free trial");
    expect((en.foot as { l1: string[] }).l1[3]).toBe("Book a call");
    expect(getFormCopy("en").pilot_line).toContain("TRIAL");
    expect((ar.nav_cta as string)).toBe("احجزوا مكالمة");
    expect((ar.f1_chip as string)).toBe("0:01");
    expect((ar.s3 as { dur: string }).dur).toBe("1:15");
    const blob = JSON.stringify({ en, ar, form: { en: getFormCopy("en"), ar: getFormCopy("ar") } });
    expect(blob).not.toContain("90-second");
    expect(blob).not.toContain("1:30");
    expect(blob).not.toContain("0:38");
    expect(blob).toContain("75-second");
    expect(blob).toContain("1:15");
    expect(getFormCopy("en").l_phone).toBe("WhatsApp number");
    expect(getFormCopy("ar").l_leads).toBe("عملاء البوابات شهرياً");
  });
});
