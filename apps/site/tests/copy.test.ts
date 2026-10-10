import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getCopy, getFormCopy } from "@/lib/copy";

function sha(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function contentFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return contentFiles(path);
    return [path];
  });
}

describe("verbatim copy", () => {
  it("matches the kit byte for byte", () => {
    expect(sha("src/content/copy.json")).toBe("84713bf828efb38c744062890a1faef941004d4b60fe5059399e542b3fdb4b29");
    expect(sha("src/content/copy.overrides.json")).toBe("4d8ae7c88731a97ca9ff55f29f06ce68ee9c03866202a67a8566ba955566e70f");
    expect(sha("src/content/form.copy.json")).toBe("6f17d88e8a112ec98f129345441db8ec99532b3cf9b8178e619e0004ba24967f");
  });

  it("renders overrides and form copy", () => {
    const en = getCopy("en");
    const ar = getCopy("ar");
    expect(en.nav_cta).toBe("Book a call");
    expect(en.cta1).toBe("Book a call");
    expect(en.offer).toContain("14-day shadow-mode trial");
    expect(en.offer).toContain("first 10 brokerages or until 31 Dec 2026, whichever comes first");
    expect(en.offer).toContain("price locked");
    expect(en.offer).toContain("custom CRM integration free");
    expect(en.offer).toContain("AED 790/month");
    expect(en.sub).toBe(
      "Every Property Finder and Bayut lead answered in seconds, in Arabic or English, on your existing WhatsApp number. Median under 5 minutes, or your month back.",
    );
    expect(String(ar.sub)).toContain("على رقم واتساب الحالي لديكم");
    const content = contentFiles("src/content")
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    expect(content).not.toContain("يستخدمه " + "وكلاؤكم");
    expect(content).not.toContain("agents already " + "use");
    expect(String(en.s4 && (en.s4 as { fine: string }).fine)).toContain(
      "No card: nothing to pay Sabbaq during the trial",
    );
    expect((getFormCopy("en").next as [string, string][])[2][1]).toContain(
      "14 days, or 30 for the first 10 brokerages or until 31 Dec 2026, whichever comes first",
    );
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
