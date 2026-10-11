import { describe, expect, it } from "vitest";
import sitemap from "../src/app/sitemap";
import { decideIndexing } from "../site.config";
import { robotsPolicy } from "../src/lib/seo";

const REQUIRED = [
  "/en",
  "/ar",
  "/en/pricing",
  "/ar/pricing",
  "/en/how-it-works",
  "/ar/how-it-works",
  "/en/guarantee",
  "/ar/guarantee",
  "/en/security",
  "/ar/security",
  "/en/book",
  "/ar/book",
  "/en/property-finder-bayut-leads",
  "/ar/property-finder-bayut-leads",
  "/en/compare",
  "/ar/compare",
  "/en/faq",
  "/en/privacy",
  "/ar/privacy",
  "/en/terms",
  "/en/refund",
  "/en/dpa",
  "/en/cookies",
];

describe("public routes", () => {
  it("lists the existing public pages on the production origin", () => {
    const urls = sitemap().map((item) => item.url);
    for (const path of REQUIRED) expect(urls).toContain(`https://getsabbaq.com${path}`);
    expect(urls.some((url) => url.includes("/en/compare/"))).toBe(true);
    expect(urls.some((url) => url.includes("/en/faq/"))).toBe(true);
    expect(urls.every((url) => url.startsWith("https://getsabbaq.com/"))).toBe(true);
  });

  it("turns indexing off for previews and for SITE_INDEXING=false", () => {
    expect(decideIndexing("https://dev.getsabbaq.com")).toBe(false);
    expect(decideIndexing("https://getsabbaq.com", "false")).toBe(false);
    expect(decideIndexing("https://getsabbaq.com")).toBe(true);
    expect(robotsPolicy(false, "https://getsabbaq.com")).toEqual({ rules: { userAgent: "*", disallow: "/" } });
  });
});
