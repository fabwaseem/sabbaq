import { describe, expect, it } from "vitest";
import { LEGAL_KINDS, loadLegal, renderLegalMarkdown } from "@/content/legal-markdown";
import { LEGAL_MARKDOWN } from "@/content/legal-sources";
import { llmsFullText, llmsText } from "@/lib/llms";
import deck from "@/content/deck.json";

const LOCALES = ["en", "ar"] as const;
const APAC = /Asia-Pacific|APAC|آسيا والمحيط الهادئ/;

describe("legal pages v1.1", () => {
  it("privacy is v1.2 and the DPA is v1.1, each with a What changed note; terms, refund and cookies stay v1.0", () => {
    for (const locale of LOCALES) {
      const privacy = loadLegal("privacy", locale);
      expect(privacy.version).toBe("1.2");
      expect(privacy.effective).toBe(locale === "en" ? "12 October 2026" : "12 أكتوبر 2026");
      expect(privacy.html).toMatch(locale === "en" ? /What changed in version 1\.2/ : /ما الذي تغيّر في الإصدار 1\.2/);
      expect(privacy.html).toMatch(locale === "en" ? /What changed in version 1\.1/ : /ما الذي تغيّر في الإصدار 1\.1/);
      expect(privacy.html).toContain("<hr />");
      expect(privacy.html).toContain("<!--email_off-->");
      expect(privacy.html).toContain('href="mailto:hello@getsabbaq.com"');
      expect(privacy.html).not.toContain("<p>---</p>");

      const dpa = loadLegal("dpa", locale);
      expect(dpa.version).toBe("1.1");
      expect(dpa.html).toMatch(locale === "en" ? /What changed in version 1\.1/ : /ما الذي تغيّر في الإصدار 1\.1/);
      expect(dpa.html).toContain("<hr />");
      expect(dpa.html).toContain("<!--email_off-->");
      expect(dpa.html).toContain('href="mailto:hello@getsabbaq.com"');
      expect(dpa.html).not.toContain("<p>---</p>");
      for (const kind of ["terms", "refund", "cookies"] as const) {
        expect(loadLegal(kind, locale).version).toBe("1.0");
      }
    }
  });

  it("no legal page still says knowledge files are in Asia-Pacific", () => {
    for (const kind of LEGAL_KINDS) {
      for (const locale of LOCALES) {
        expect(LEGAL_MARKDOWN[kind][locale]).not.toMatch(APAC);
      }
    }
  });

  it("renders a horizontal rule instead of a literal ---", () => {
    const { html } = renderLegalMarkdown("Para one.\n\n---\n\n**Note:** two.", "en");
    expect(html).toBe("<p>Para one.</p>\n<hr />\n<p><strong>Note:</strong> two.</p>");
  });
});

describe("site copy matches the v1.1 hosting and backup facts", () => {
  it("deck has no Asia-Pacific or 'about 60 days' backup text", () => {
    for (const slot of deck as Array<{ id: string; en?: string; ar?: string }>) {
      for (const text of [slot.en ?? "", slot.ar ?? ""]) {
        expect(text, slot.id).not.toMatch(APAC);
        expect(text, slot.id).not.toMatch(/about 60 days|نحو 60 يوم/);
      }
    }
  });

  it("llms.txt and llms-full.txt have no Asia-Pacific or 'about 60 days' backup text", () => {
    for (const text of [llmsText("https://getsabbaq.com"), llmsFullText("https://getsabbaq.com")]) {
      expect(text).not.toMatch(APAC);
      expect(text).not.toMatch(/about 60 days|نحو 60 يوم|لنحو 60/);
    }
  });
});
