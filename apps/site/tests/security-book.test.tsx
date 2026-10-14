import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BookArticle } from "@/components/content/BookArticle";
import { SecurityArticle } from "@/components/content/SecurityArticle";
import { Home } from "@/components/home/Home";
import deck from "@/content/deck.json";
import { getFormCopy } from "@/lib/copy";
import { site } from "@/lib/config";
import { slot } from "@/lib/deck";
import { text } from "@/lib/types";
import { backupLine, hostingLine, siteNumbers, type SiteNumbers } from "@/lib/site-numbers";

const APPROVED = "Daily backups are encrypted and copied off-site to EU storage, retained for 30 days; restores are tested.";
const ISOLATION = "Each brokerage's data is logically separated by workspace and enforced on every request.";
const CALENDLY = "https://calendly.com/waseemaofficial/sabbaq-15-min-lead-response-review";

type Row = { id: string; en: string; ar: string };

function row(id: string): Row {
  const found = (deck as Row[]).find((item) => item.id === id);
  if (!found) throw new Error(`missing slot ${id}`);
  return found;
}

function visible(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&#x2F;/g, "/");
}

function textOf(html: string): string {
  return visible(html).replace(/<[^>]+>/g, "");
}

describe("security page", () => {
  it("renders the v1.3.5 hosting, backup, encryption and trust rows in both locales", () => {
    expect(slot("en", "sec.ops.backup")).toBe(APPROVED);
    expect(slot("en", "sec.ops.backup")).toBe(backupLine("en"));
    expect(slot("ar", "sec.ops.backup")).toBe(backupLine("ar"));
    expect(slot("en", "sec.host.1")).toBe(hostingLine("en", "primary"));
    expect(slot("ar", "sec.host.1")).toBe(hostingLine("ar", "primary"));
    expect(slot("en", "sec.host.2")).toBe(hostingLine("en", "knowledge"));
    expect(slot("ar", "sec.host.2")).toBe(hostingLine("ar", "knowledge"));
    expect(slot("en", "sec.enc.3")).toBe(ISOLATION);
    expect(slot("en", "home.s03.h1")).toBe("Stop losing leads to slow replies.");

    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
      expect(row(`sec.check.y${n}`).en, `y${n} en`).toBe(row(`home.s10.y${n}`).en);
      expect(row(`sec.check.y${n}`).ar, `y${n} ar`).toBe(row(`home.s10.y${n}`).ar);
      expect(slot("en", `sec.check.y${n}`)).toBe(slot("en", `home.s10.y${n}`));
    }

    for (const locale of ["en", "ar"] as const) {
      const raw = renderToStaticMarkup(createElement(SecurityArticle, { locale }));
      const html = textOf(raw);
      const home = textOf(renderToStaticMarkup(createElement(Home, { locale })));
      for (const id of ["sec.host.1", "sec.host.2", "sec.host.3", "sec.host.4", "sec.host.7", "sec.host.5", "sec.enc.1", "sec.enc.2", "sec.ops.h2", "sec.ops.backup", "sec.ops.incident", "sec.ops.disclose"]) {
        expect(html, id).toContain(slot(locale, id));
      }
      expect(raw).toContain("mailto:");
      expect(html.toLowerCase()).not.toContain("encrypted at rest");
      expect(html).not.toMatch(/Asia-Pacific|APAC|آسيا والمحيط/);
      expect(html).not.toContain("The app, database and logs run on");
      expect(html).not.toContain("Knowledge files and encrypted off-site backups are on");
      const y4 = html.indexOf(slot(locale, "home.s10.y4"));
      const y8 = html.indexOf(slot(locale, "home.s10.y8"));
      const y5 = html.indexOf(slot(locale, "home.s10.y5"));
      expect(y4).toBeGreaterThan(-1);
      expect(y4).toBeLessThan(y8);
      expect(y8).toBeLessThan(y5);
      expect(html.indexOf(slot(locale, "sec.host.4"))).toBeLessThan(html.indexOf(slot(locale, "sec.host.7")));
      expect(html.indexOf(slot(locale, "sec.host.7"))).toBeLessThan(html.indexOf(slot(locale, "sec.host.5")));
      const homeY4 = home.indexOf(slot(locale, "home.s10.y4"));
      const homeY8 = home.indexOf(slot(locale, "home.s10.y8"));
      const homeY5 = home.indexOf(slot(locale, "home.s10.y5"));
      expect(homeY4).toBeLessThan(homeY8);
      expect(homeY8).toBeLessThan(homeY5);
      expect(home).toContain(slot(locale, "home.s03.h1"));
    }
  });

  it("takes backup days and host names from site config", () => {
    const changed = {
      ...siteNumbers,
      hosting: { ...siteNumbers.hosting, primaryVendor: "ExampleHost", knowledgeVendor: "Example R2", backupRetentionDays: 14 },
    } as unknown as SiteNumbers;
    expect(slot("en", "sec.ops.backup", undefined, changed)).toBe(
      "Daily backups are encrypted and copied off-site to EU storage, retained for 14 days; restores are tested.",
    );
    expect(slot("ar", "sec.ops.backup", undefined, changed)).toContain("14");
    expect(slot("en", "sec.host.1", undefined, changed)).toBe(hostingLine("en", "primary", changed));
    expect(slot("en", "sec.host.2", undefined, changed)).toBe(hostingLine("en", "knowledge", changed));
    expect(slot("en", "sec.host.2", undefined, changed)).toContain("Example R2");
    expect(slot("en", "sec.host.1", undefined, changed)).toContain("ExampleHost");
    expect(slot("en", "sec.host.1", undefined, changed)).toContain("behind Cloudflare");
  });
});

describe("book page", () => {
  it("keeps a plain Calendly link and the contact form", () => {
    for (const locale of ["en", "ar"] as const) {
      const raw = renderToStaticMarkup(createElement(BookArticle, { locale }));
      const html = visible(raw);
      expect(html).toContain(slot(locale, "book.calendly.h"));
      expect(html).toContain(slot(locale, "book.calendly.cta"));
      expect(html).toContain(text(getFormCopy(locale).l_name));
      expect(html).toContain(text(getFormCopy(locale).ph_phone));
      expect(html).toContain("<select");
      expect(html).toContain(`href="${CALENDLY}"`);
      expect(html).toContain('target="_blank"');
      expect(html).toContain('rel="noopener noreferrer"');
      expect(html).toContain("<form");
      expect(html).not.toContain("= home.s14");
      expect(raw).not.toContain("<iframe");
      expect(raw).not.toMatch(/assets\.calendly\.com|calendly\.com\/assets|calendly-widget/);
      if (site.appLinksEnabled) {
        expect(html).toContain(slot(locale, "book.trial"));
        expect(html).toContain("/signup?");
        expect(html).toContain(`locale=${locale}`);
        expect(html).toContain("src=book");
      } else {
        expect(html).not.toContain(slot(locale, "book.trial"));
        expect(html).not.toMatch(/\/signup|\/login|app\.getsabbaq\.com/);
      }
    }
  });
});
