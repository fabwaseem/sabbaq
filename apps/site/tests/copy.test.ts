import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getCopy, getFormCopy } from "@/lib/copy";

function sha(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

describe("verbatim copy", () => {
  it("matches the kit byte for byte", () => {
    expect(sha("src/content/copy.json")).toBe("58cf3b5831d2797d970157d4b084214b7049be12cac8ecd8fe5fd03199221541");
    expect(sha("src/content/copy.overrides.json")).toBe("8607ee06e472376bba7170c632bf16d84195d397634b08ecf8ef9d188b430760");
    expect(sha("src/content/form.copy.json")).toBe("8532d7c3be753ee2e7c3f7e31f8b6309ff0574785b11562b6a38d26e7dcb760f");
  });

  it("renders overrides and form copy", () => {
    const en = getCopy("en");
    const ar = getCopy("ar");
    expect(en.nav_cta).toBe("Book a 15-min demo");
    expect(en.cta1).toBe("Book a 15-min demo");
    expect(en.f1_chip).toBe("0:01");
    expect(String(en.s3 && (en.s3 as { lede: string }).lede)).toContain("75-second");
    expect((en.s3 as { dur: string }).dur).toBe("1:15");
    expect((en.s2 as { steps: string[][] }).steps[0][1]).toContain("about 1–2 seconds");
    expect((en.s4 as { btn: string }).btn).toBe("See the plans");
    expect((en.s4 as { fine_append: string }).fine_append).toContain("about 1–2 seconds");
    expect((en.foot as { l1: string[] }).l1[3]).toBe("Book a 15-min demo");
    expect((ar.nav_cta as string)).toBe("احجزوا عرضاً توضيحياً (<bdi dir=\"ltr\">15</bdi> دقيقة)");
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
