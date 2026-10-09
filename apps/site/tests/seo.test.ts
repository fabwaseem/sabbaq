import { describe, expect, it } from "vitest";
import { allDocuments, hubCopy, publishedIn, relatedFaqs, renderedBlob } from "@/content/seo";
import sitemap from "@/app/sitemap";
import { brand } from "@/lib/brand-facts";
import { llmsText } from "@/lib/llms";
import { AI_CRAWLERS, homeGraph, robotsPolicy } from "@/lib/seo";
import { decideIndexing, PRODUCTION_SITE_URL } from "../site.config";

const PUBLISHED = ["F1", "F4", "F5", "F8", "F9", "F10", "F18"];

describe("page status", () => {
  it("publishes only the cleared English FAQs with no open checks", () => {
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
    const cost = renderedBlob(allDocuments().find((doc) => doc.id === "F2")!, "en").toLowerCase();
    expect(cost).not.toContain("35");
    expect(cost).not.toContain("portal lead price of");
    const channel = renderedBlob(allDocuments().find((doc) => doc.id === "F18")!, "en");
    expect(channel).not.toContain("9,785");
    expect(channel).not.toContain("9785");
    expect(channel).not.toContain("32,294");
    expect(channel).not.toContain("32294");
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
    expect(urls.some((url) => url.endsWith("/en/faq/reply-time-property-finder-bayut-leads"))).toBe(true);
    expect(urls.some((url) => url.includes("/ar/faq/"))).toBe(false);
    expect(urls.some((url) => url.includes("cost-of-unanswered-property-leads"))).toBe(false);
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
    expect(org?.sameAs).toEqual([
      "https://www.linkedin.com/company/getsabbaq/",
      "https://www.instagram.com/getsabbaq/",
      "https://www.youtube.com/@getsabbaq",
      "https://www.tiktok.com/@getsabbaq",
      "https://www.facebook.com/profile.php?id=61595081197455",
    ]);
    expect(org?.sameAs).toEqual([...brand.sameAs]);
  });

  it("indexes the production origin and stays closed on every other host", () => {
    const preview = "https://site.preview.sslip.io";
    expect(decideIndexing(PRODUCTION_SITE_URL)).toBe(true);
    expect(decideIndexing(`${PRODUCTION_SITE_URL}/`)).toBe(true);
    expect(decideIndexing(preview)).toBe(false);
    expect(decideIndexing("http://localhost:3000")).toBe(false);
    expect(decideIndexing("https://www.getsabbaq.com")).toBe(false);
    expect(decideIndexing(PRODUCTION_SITE_URL, "false")).toBe(false);
    expect(decideIndexing(preview, "true")).toBe(false);

    const production = robotsPolicy(decideIndexing(PRODUCTION_SITE_URL), PRODUCTION_SITE_URL);
    expect(production.sitemap).toBe(`${PRODUCTION_SITE_URL}/sitemap.xml`);
    const openRules = Array.isArray(production.rules) ? production.rules : [production.rules];
    expect(openRules[0]).toEqual({ userAgent: "*", allow: "/" });

    const closed = robotsPolicy(decideIndexing(preview), preview);
    expect(closed).toEqual({ rules: { userAgent: "*", disallow: "/" } });
    expect(closed).not.toHaveProperty("sitemap");
  });
});
