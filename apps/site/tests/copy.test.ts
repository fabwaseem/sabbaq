import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getCopy, getFormCopy } from "@/lib/copy";

function sha(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

describe("verbatim copy", () => {
  it("matches the kit byte for byte", () => {
    expect(sha("src/content/copy.json")).toBe("a591d8427fb6854ac90a11e7fcd9bd2afd4e6b9b7285cddbb215e875b2e104c9");
    expect(sha("src/content/copy.overrides.json")).toBe("b795ace574948d09c3fe90fcf49a77df2f1ede6f6db7881f6e16927bd33014e0");
    expect(sha("src/content/form.copy.json")).toBe("d55ab6c4e30fd38009ef36a14b696dd229fa68a9628c6e0868c996cf605b22d3");
  });

  it("renders overrides and form copy", () => {
    const en = getCopy("en");
    const ar = getCopy("ar");
    expect(en.nav_cta).toBe("Book a call");
    expect(en.cta1).toBe("Book a call");
    expect(en.offer).toContain("Free 14-day trial");
    expect(en.offer).toContain("30 days for founding brokerages");
    expect(en.offer).toContain("AED 790/month");
    expect(en.sub).toContain("Every Property Finder and Bayut lead answered in seconds");
    expect(String(en.s4 && (en.s4 as { fine: string }).fine)).toContain(
      "No card: nothing to pay Sabbaq during the trial",
    );
    expect((getFormCopy("en").next as [string, string][])[2][1]).toContain("14 days, or 30 for founding brokerages");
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
