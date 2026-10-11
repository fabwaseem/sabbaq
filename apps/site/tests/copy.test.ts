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
    expect(sha("src/content/copy.json")).toBe("c3aefc6b081e4acb74106a52f402901e0c7c3ba911f7eabcb36bfe6eaefc448c");
    expect(sha("src/content/copy.overrides.json")).toBe("cba2b08026465e92913bf042b289e18e86846c74fd1bd2d0abaf800f0d0ad43f");
    expect(sha("src/content/form.copy.json")).toBe("92ccc9c5b3cfcb48819fc1527cfaaec3c2124eb1b5666bdd9261b2fb4c1ac703");
  });

  it("renders overrides and form copy", () => {
    const en = getCopy("en");
    const ar = getCopy("ar");
    expect(en.nav_cta).toBe("Book a call");
    expect(en.cta1).toBe("Book a call");
    expect(en.offer).toContain("7-day trial");
    expect(en.offer).not.toContain("founding");
    expect(en.offer).not.toContain("price locked");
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
      "7 days on every plan",
    );
    expect(en.f1_chip).toBe("0:01");
    expect(String(en.s3 && (en.s3 as { lede: string }).lede)).toContain("75-second");
    expect((en.s3 as { dur: string }).dur).toBe("1:15");
    expect((en.s2 as { steps: string[][] }).steps[0][1]).toContain("about 1–2 seconds");
    expect((en.s4 as { btn: string }).btn).toBe("Start with a call");
    expect((en.s4 as { tier: string }).tier).toBe("Growth");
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
