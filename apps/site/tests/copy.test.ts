import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getCopy, getFormCopy } from "@/lib/copy";

function sha(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

describe("verbatim copy", () => {
  it("matches the kit byte for byte", () => {
    expect(sha("src/content/copy.json")).toBe("021d35c36c13bd4f5117f43bb70f0aa41d88cdc991e3286f3830d767b56b0e5b");
    expect(sha("src/content/copy.overrides.json")).toBe("3ed7a391f9ae6cf6797dc7b67e1e5ce9bffb9db167a05b2c76f21310cb437089");
    expect(sha("src/content/form.copy.json")).toBe("72bfa5197fac25e21e3a7e1c4e3a803f509cfd6b61fc61ca10dcbf716e8e712e");
  });

  it("renders overrides and form copy", () => {
    const en = getCopy("en");
    const ar = getCopy("ar");
    expect(en.nav_cta).toBe("Book a demo");
    expect(en.cta1).toBe("Book a demo");
    expect(en.f1_chip).toBe("0:01");
    expect(String(en.s3 && (en.s3 as { lede: string }).lede)).toContain("75-second");
    expect((en.s3 as { dur: string }).dur).toBe("1:15");
    expect((en.s2 as { steps: string[][] }).steps[0][1]).toContain("about 1–2 seconds");
    expect((en.s4 as { btn: string }).btn).toBe("Start with a demo");
    expect((en.s4 as { fine_append: string }).fine_append).toContain("about 1–2 seconds");
    expect((en.foot as { l1: string[] }).l1[3]).toBe("Book a demo");
    expect((ar.nav_cta as string)).toBe("احجزوا عرضاً توضيحياً");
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
