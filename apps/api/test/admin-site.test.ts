import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { indexNowAudit, sitemapReport, urlsFromSitemap } from "../src/modules/admin/site.controller";

describe("admin site", () => {
  it("counts sitemap urls, treats a 500 as down, and keeps the IndexNow key out of the audit", () => {
    const xml = `<?xml version="1.0"?><urlset><url><loc>https://getsabbaq.com/en/pricing</loc></url><url><loc>https://getsabbaq.com/ar</loc></url><url><loc>https://getsabbaq.com/></loc></url><url><loc>http://getsabbaq.com/en</loc></url></urlset>`;
    const urls = urlsFromSitemap(xml);
    expect(urls).toEqual(["https://getsabbaq.com/en/pricing", "https://getsabbaq.com/ar"]);
    expect(sitemapReport(200, xml).pricing).toBe(true);
    expect(sitemapReport(500, xml)).toEqual({ ok: true, status: "down", urls: 0, pricing: false });
    const key = "indexnow-secret-key";
    const meta = indexNowAudit(urls.length);
    expect(JSON.stringify(meta)).not.toContain(key);
    expect(meta).toEqual({ count: 2 });
    const script = readFileSync(new URL("../../../apps/site/scripts/indexnow.mjs", import.meta.url), "utf8");
    expect(script).toContain("INDEXNOW_KEY");
    expect(script).not.toContain("042fe4d680815bf7b231d645f35f058b");
  });
});
