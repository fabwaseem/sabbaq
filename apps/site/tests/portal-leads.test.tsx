import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Home } from "@/components/home/Home";
import PortalLeadsPage, { generateMetadata } from "@/app/[locale]/property-finder-bayut-leads/page";
import sitemap from "@/app/sitemap";
import deck from "@/content/deck.json";
import { slot } from "@/lib/deck";
import { splitPortalRoutes } from "@/lib/portal-routes";
import { site, type Locale } from "@/lib/config";

const PFB_IDS = (deck as { id: string }[]).map((row) => row.id).filter((id) => id.startsWith("pfb."));

function graph(html: string): { "@type"?: string; mainEntity?: { name: string; acceptedAnswer: { text: string } }[] }[] {
  const raw = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  expect(raw).toBeTruthy();
  return JSON.parse(raw!)["@graph"];
}

/** Static markup escapes apostrophes. Deck strings are compared after decoding. */
function decode(html: string): string {
  return html.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
}

describe("Property Finder and Bayut leads", () => {
  it("keeps the home hero and splits the two portal routes from the deck sentence", () => {
    expect(slot("en", "home.s03.h1")).toBe("Stop losing leads to slow replies.");
    expect(renderToStaticMarkup(createElement(Home, { locale: "en" }))).toContain("Stop losing leads to slow replies.");
    for (const locale of ["en", "ar"] as const) {
      const body = slot(locale, "pfb.route.body");
      const routes = splitPortalRoutes(body);
      expect(`${routes.email} ${routes.chat}`).toBe(body);
      expect(routes.email.length).toBeGreaterThan(routes.chat.length);
      expect(routes.chat).toMatch(locale === "en" ? /portal profile uses your number/ : /ملف الوكيل على البوابة يستخدم رقمكم/);
    }
  });

  it("renders both locales from every pfb slot, with the SLA step, FAQPage, and the guarantee answer", async () => {
    expect(PFB_IDS.length).toBeGreaterThan(30);
    const urls = sitemap().map((entry) => entry.url);
    expect(urls.some((url) => url.endsWith("/en/property-finder-bayut-leads"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/ar/property-finder-bayut-leads"))).toBe(true);
    expect(readFileSync("src/app/[locale]/layout.tsx", "utf8")).toContain('dir={locale === "ar" ? "rtl" : "ltr"}');

    const refund = {
      en: readFileSync("src/content/legal/refund.en.md", "utf8"),
      ar: readFileSync("src/content/legal/refund.ar.md", "utf8"),
    };

    for (const locale of ["en", "ar"] as Locale[]) {
      const meta = await generateMetadata({ params: Promise.resolve({ locale }) });
      expect(meta.title).toBe(slot(locale, "pfb.seo.title"));
      expect(meta.description).toBe(slot(locale, "pfb.seo.meta"));
      expect(meta.alternates?.languages).toMatchObject({
        en: "/en/property-finder-bayut-leads",
        ar: "/ar/property-finder-bayut-leads",
      });

      const html = renderToStaticMarkup(await PortalLeadsPage({ params: Promise.resolve({ locale }) }));
      const page = decode(html);
      for (const id of PFB_IDS) {
        const text = slot(locale, id);
        expect(text, id).not.toBe("");
        if (id === "pfb.seo.title") {
          expect(meta.title, `${locale} ${id}`).toBe(text);
          continue;
        }
        if (id === "pfb.cta" || id === "pfb.close.cta" || id === "pfb.route.body") {
          continue;
        }
        if (id === "pfb.badge.pf" || id === "pfb.badge.bayut") {
          const colon = text.indexOf(":");
          const body = text.slice(colon + 1).trim();
          const capped = body ? body.charAt(0).toLocaleUpperCase(locale) + body.slice(1) : body;
          expect(page, `${locale} ${id} title`).toContain(text.slice(0, colon).trim());
          expect(page, `${locale} ${id} body`).toContain(capped);
          continue;
        }
        expect(page, `${locale} ${id}`).toContain(text);
      }
      for (const id of ["pfb.cta", "pfb.close.cta"] as const) {
        const parts = slot(locale, id).split(" · ");
        if (site.appLinksEnabled) {
          for (const part of parts) expect(page, `${locale} ${id}`).toContain(part);
        } else {
          expect(page, `${locale} ${id}`).toContain(parts[1]);
          expect(page, `${locale} ${id}`).not.toContain(parts[0]);
        }
      }

      const demo = slot(locale, "pfb.cta").split(" · ")[1] ?? "";
      const demoPattern = demo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(page.match(new RegExp(demoPattern, "g"))?.length).toBe(2);
      const button = site.appLinksEnabled ? "btn btn-ghost" : "btn btn-primary";
      const closeButton = site.appLinksEnabled ? "btn btn-ghost-dark" : "btn btn-primary";
      expect(html).toMatch(new RegExp(`pricing-top[\\s\\S]*class="${button}"[^>]*>${demoPattern}`));
      expect(html).toMatch(new RegExp(`closing[\\s\\S]*class="${closeButton}"[^>]*>${demoPattern}`));
      if (!site.appLinksEnabled) expect(html).not.toMatch(/\/signup|\/login|app\.getsabbaq\.com/);

      const routes = splitPortalRoutes(slot(locale, "pfb.route.body"));
      expect(html).toContain('class="route-grid"');
      expect(page).toContain(routes.email);
      expect(page).toContain(routes.chat);
      expect(page).toContain(slot(locale, "pfb.route.dubizzle"));

      expect(html).toContain('class="timeline flow"');
      expect(page).toContain(`<li id="sla">${slot(locale, "pfb.flow.3")}</li>`);
      expect(slot(locale, "pfb.flow.3")).toContain("5:00");

      const faq = graph(html).find((node) => node["@type"] === "FAQPage");
      expect(faq?.mainEntity?.map((item) => item.name)).toEqual([1, 2, 3, 4, 5].map((n) => slot(locale, `pfb.faq.q${n}`)));
      expect(faq?.mainEntity?.map((item) => item.acceptedAnswer.text)).toEqual([1, 2, 3, 4, 5].map((n) => slot(locale, `pfb.faq.a${n}`)));

      const answer = slot(locale, "pfb.faq.a5");
      expect(answer).toMatch(/Meta/);
      expect(refund[locale]).toMatch(/Meta/);
      if (locale === "en") {
        expect(answer).toContain("once Meta approves your WhatsApp intro template");
        expect(answer).toContain("from when the email reaches your workspace to our first WhatsApp message");
        expect(refund.en).toContain("once Meta has approved the workspace's WhatsApp intro template");
        expect(refund.en).toContain("from when Sabbaq receives the lead email to Sabbaq's first WhatsApp message");
      } else {
        expect(answer).toContain("بعد موافقة Meta على قالب رسالة التعريف عبر واتساب");
        expect(answer).toContain("من وصول البريد إلى مساحة عملكم حتى أول رسالة واتساب منا");
        expect(refund.ar).toContain("بعد أن توافق Meta على قالب رسالة التعريف عبر واتساب");
        expect(refund.ar).toContain("من استلام سبّاق لرسالة البريد الإلكتروني");
        expect(refund.ar).toContain("حتى أول رسالة واتساب");
      }

      const denial = slot(locale, "pfb.no.body");
      const denialLead = denial.split(/(?<=\.)\s+/)[0] ?? "";
      const withoutDenials = ["pfb.no.body", "pfb.faq.a1"].reduce((text, id) => text.split(slot(locale, id)).join(""), page).split(denialLead).join("");
      expect(withoutDenials).not.toMatch(/portal API/i);
      expect(withoutDenials).not.toContain("واجهة برمجية");
      const withoutSource = page.split(slot(locale, "pfb.faq.a3")).join("");
      expect(withoutSource).not.toMatch(/which portal/i);
      expect(withoutSource).not.toContain("البوابة التي جاءت");
      for (const name of ["Houzez", "JustProperty", "Property Monitor", "OpenSooq", "Rightmove"]) {
        expect(page).not.toContain(name);
      }
    }
  });
});
