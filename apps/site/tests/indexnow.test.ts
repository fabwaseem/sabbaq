import { afterEach, describe, expect, it, vi } from "vitest";
import { indexNowAllowed, indexNowArgs, urlsFromSitemap } from "../scripts/indexnow.mjs";

afterEach(() => {
  vi.restoreAllMocks();
});

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset>
  <url><loc>https://getsabbaq.com/en</loc></url>
  <url><loc>https://getsabbaq.com/ar</loc></url>
  <url><loc>https://getsabbaq.com/ar/pricing?plan=growth&amp;bill=year</loc></url>
  <url><loc>https://getsabbaq.com/></loc></url>
  <url><loc>https://getsabbaq.com/ar/compare/sabbaq-vs-ai-agency"</loc></url>
  <url><loc>https://example.com/en</loc></url>
  <url><loc>http://getsabbaq.com/en</loc></url>
  <url><loc>https://getsabbaq.com/en</loc></url>
  <url><loc>https://www.getsabbaq.com/en</loc></url>
  <url><loc>https://getsabbaq.com/a b</loc></url>
  <url><loc>https://getsabbaq.com/tick\`mark</loc></url>
</urlset>`;

describe("IndexNow sitemap urls", () => {
  it("keeps only clean https getsabbaq.com urls from loc values", () => {
    const dropped: string[] = [];
    vi.spyOn(console, "error").mockImplementation((message?: unknown) => {
      dropped.push(String(message));
    });
    expect(urlsFromSitemap(SITEMAP)).toEqual([
      "https://getsabbaq.com/en",
      "https://getsabbaq.com/ar",
      "https://getsabbaq.com/ar/pricing?plan=growth&bill=year",
    ]);
    const logged = dropped.join("\n");
    expect(logged).toContain("https://getsabbaq.com/>");
    expect(logged).toContain('https://getsabbaq.com/ar/compare/sabbaq-vs-ai-agency"');
    expect(logged).toContain("https://example.com/en");
    expect(logged).toContain("http://getsabbaq.com/en");
    expect(logged).toContain("https://getsabbaq.com/en");
    expect(logged).toContain("https://www.getsabbaq.com/en");
    expect(logged).toContain("https://getsabbaq.com/a b");
    expect(logged).toContain("https://getsabbaq.com/tick`mark");
  });

  it("accepts the configured host and still refuses to submit off production", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const xml = `<urlset><url><loc>https://preview.example/en</loc></url><url><loc>https://getsabbaq.com/en</loc></url></urlset>`;
    expect(urlsFromSitemap(xml, "preview.example")).toEqual(["https://preview.example/en"]);
    expect(indexNowAllowed("getsabbaq.com")).toBe(true);
    expect(indexNowAllowed("getsabbaq.com", "true")).toBe(true);
    expect(indexNowAllowed("getsabbaq.com", "false")).toBe(false);
    expect(indexNowAllowed("preview.example")).toBe(false);
    expect(indexNowAllowed("localhost", "true")).toBe(false);
  });

  it("reads the sitemap override and the dry-run flag", () => {
    expect(indexNowArgs(["--dry-run"], {})).toEqual({
      dryRun: true,
      sitemapUrl: "https://getsabbaq.com/sitemap.xml",
      host: "getsabbaq.com",
    });
    expect(indexNowArgs(["--sitemap", "https://preview.example/sitemap.xml"], {})).toMatchObject({
      dryRun: false,
      sitemapUrl: "https://preview.example/sitemap.xml",
      host: "preview.example",
    });
    expect(indexNowArgs([], { SITEMAP_URL: "https://getsabbaq.com/sitemap.xml" }).sitemapUrl).toBe("https://getsabbaq.com/sitemap.xml");
    expect(indexNowArgs([], { NEXT_PUBLIC_SITE_URL: "https://preview.example" })).toMatchObject({
      sitemapUrl: "https://preview.example/sitemap.xml",
      host: "preview.example",
    });
  });
});
