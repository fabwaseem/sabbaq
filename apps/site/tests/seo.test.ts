import { describe, expect, it } from "vitest";
import { allDocuments, hubCopy, publishedIn, relatedFaqs, renderedBlob } from "@/content/seo";
import sitemap from "@/app/sitemap";
import { brand } from "@/lib/brand-facts";
import { llmsText } from "@/lib/llms";
import { AI_CRAWLERS, homeGraph, robotsPolicy } from "@/lib/seo";

const PUBLISHED = ["F4", "F8", "F9", "F10"];

describe("page status", () => {
  it("publishes only the four English FAQs with no open checks", () => {
    const published = allDocuments()
      .filter((doc) => doc.en.status === "published")
      .map((doc) => doc.id)
      .sort();
    expect(published).toEqual([...PUBLISHED].sort());
    for (const doc of allDocuments()) {
      if (PUBLISHED.includes(doc.id)) expect(doc.verify).toEqual([]);
    }
  });

  it("keeps Arabic, the legal page, the pricing page and the measurement page in draft", () => {
    for (const doc of allDocuments()) expect(doc.ar.status).toBe("draft");
    for (const id of ["F6", "F15", "F17"]) {
      expect(allDocuments().find((doc) => doc.id === id)?.en.status).toBe("draft");
    }
    expect(hubCopy("faq", "ar").status).toBe("draft");
    expect(hubCopy("compare", "en").status).toBe("draft");
    expect(hubCopy("compare", "ar").status).toBe("draft");
  });

  it("does not render verification markers or the unapproved legal sentence", () => {
    for (const doc of allDocuments()) {
      for (const locale of ["en", "ar"] as const) {
        const blob = renderedBlob(doc, locale).toLowerCase();
        expect(blob).not.toContain("[verify]");
        expect(blob).not.toContain("not aware of a ban");
        expect(blob).not.toContain("we're not aware");
        expect(blob).not.toContain("we’re not aware");
      }
    }
  });

  it("links each published FAQ to three other viewable FAQs", () => {
    for (const doc of publishedIn("faq", "en")) {
      const related = relatedFaqs(doc, "en");
      expect(related).toHaveLength(3);
      expect(related.every((item) => item.en.status === "published")).toBe(true);
    }
  });
});

describe("indexing files", () => {
  it("stays closed until the indexing flag is on, then names the AI crawlers and the sitemap", () => {
    expect(robotsPolicy(false, "https://example.test")).toEqual({
      rules: { userAgent: "*", disallow: "/" },
    });
    const open = robotsPolicy(true, "https://example.test");
    expect(open.sitemap).toBe("https://example.test/sitemap.xml");
    const rules = Array.isArray(open.rules) ? open.rules : [open.rules];
    expect(rules.map((rule) => rule.userAgent)).toEqual(["*", ...AI_CRAWLERS]);
    expect(rules.every((rule) => rule.allow === "/")).toBe(true);
  });

  it("leaves draft URLs out of the sitemap and keeps hreflang on the published ones", () => {
    const entries = sitemap();
    const urls = entries.map((entry) => entry.url);
    expect(urls.some((url) => url.endsWith("/en/faq/does-meta-charge-for-ai-replies-whatsapp"))).toBe(true);
    expect(urls.some((url) => url.includes("/ar/faq/"))).toBe(false);
    expect(urls.some((url) => url.includes("reply-time-property-finder"))).toBe(false);
    expect(urls.some((url) => url.includes("/compare/"))).toBe(false);
    const published = entries.find((entry) => entry.url.endsWith("/en/faq/what-is-shadow-mode-ai-whatsapp"));
    expect(published?.alternates?.languages).toMatchObject({
      en: expect.stringContaining("/en/faq/what-is-shadow-mode-ai-whatsapp"),
      ar: expect.stringContaining("/ar/faq/what-is-shadow-mode-ai-whatsapp"),
      "x-default": expect.stringContaining("/en/faq/what-is-shadow-mode-ai-whatsapp"),
    });
  });

  it("builds llms.txt from the shared brand facts and published pages only", () => {
    const text = llmsText("https://example.test");
    expect(text).toContain(brand.nameAr);
    expect(text).toContain(brand.description);
    expect(text).toContain(brand.audience);
    expect(text).toContain(brand.location);
    expect(text).toContain("/en/faq/does-meta-charge-for-ai-replies-whatsapp");
    expect(text).not.toContain("is-ai-whatsapp-assistant-legal");
    expect(text).not.toContain("[VERIFY]");
    const org = homeGraph("https://example.test").find((node) => node["@type"] === "Organization");
    expect(org?.name).toBe(brand.name);
    expect(org?.alternateName).toBe(brand.nameAr);
    expect(org).not.toHaveProperty("sameAs");
  });
});
