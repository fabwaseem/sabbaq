import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import HowItWorksPage, { generateMetadata } from "@/app/[locale]/how-it-works/page";
import { Home } from "@/components/home/Home";
import deckJson from "@/content/deck.json";
import { site } from "@/lib/config";
import { slot } from "@/lib/deck";
import { siteNumbers } from "@/lib/site-numbers";

vi.mock("next/image", () => ({
  default: (props: { alt?: string }) => createElement("img", { alt: props.alt ?? "" }),
}));

type DeckSlot = { id: string; en: string; ar: string; removed: boolean };

const hiwIds = (deckJson as DeckSlot[]).filter((row) => row.id.startsWith("hiw.") && !row.removed).map((row) => row.id);

const SETUP = [
  "Set up your brokerage",
  "Add your team",
  "Add your listings (optional)",
  "Add AI knowledge (optional)",
  "Connect WhatsApp",
  "Plan and 7-day trial",
  "Go live",
] as const;

const SETUP_AR = [
  "أعدّوا ملف وكالتكم",
  "أضيفوا فريقكم",
  "أضيفوا عقاراتكم (اختياري)",
  "أضيفوا المعرفة (اختياري)",
  "اربطوا واتساب",
  "الباقة وتجربة 7 أيام",
  "التشغيل المباشر",
] as const;

function visible(html: string) {
  return html.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
}

async function page(locale: "en" | "ar") {
  const element = await HowItWorksPage({ params: Promise.resolve({ locale }) });
  return visible(renderToStaticMarkup(element));
}

function howTo(html: string) {
  const raw = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  expect(raw).toBeTruthy();
  const graph = JSON.parse(raw!.replace(/\\u003c/g, "<"))["@graph"] as Array<Record<string, unknown>>;
  const node = graph.find((item) => item["@type"] === "HowTo");
  expect(node).toBeTruthy();
  return node!["step"] as Array<{ "@type": string; position: number; name: string; text: string }>;
}

describe("how it works", () => {
  it("ships English and Arabic from every hiw slot, with seven setup steps and a 5:00 SLA", async () => {
    const layout = readFileSync("src/app/[locale]/layout.tsx", "utf8");
    expect(layout).toContain('dir={locale === "ar" ? "rtl" : "ltr"}');

    for (const locale of ["en", "ar"] as const) {
      const html = await page(locale);
      const meta = await generateMetadata({ params: Promise.resolve({ locale }) });
      expect(meta.title).toBe(slot(locale, "hiw.seo.title"));
      expect(meta.description).toBe(slot(locale, "hiw.seo.meta"));
      for (const id of hiwIds) {
        const text = slot(locale, id);
        expect(text, id).not.toBe("");
        if (id === "hiw.seo.title") continue;
        if (id === "hiw.cta" || id.endsWith(".cta")) {
          const parts = text.split(" · ");
          if (site.appLinksEnabled) {
            for (const part of parts) expect(html, id).toContain(part);
          } else {
            expect(html, id).toContain(parts[1] ?? slot(locale, "home.s02.demo"));
            expect(html, id).not.toContain(parts[0]);
          }
          continue;
        }
        expect(html, id).toContain(text);
      }

      const titles = [1, 2, 3, 4, 5, 6, 7].map((n) => slot(locale, `hiw.setup.s${n}.t`));
      const bodies = [1, 2, 3, 4, 5, 6, 7].map((n) => slot(locale, `hiw.setup.s${n}.b`));
      let cursor = html.indexOf('class="setup-timeline"');
      expect(cursor).toBeGreaterThan(-1);
      for (const title of titles) {
        const at = html.indexOf(title, cursor);
        expect(at, title).toBeGreaterThan(cursor);
        cursor = at + title.length;
      }
      expect(titles[2]).toMatch(locale === "ar" ? /اختياري/ : /optional/);
      expect(titles[3]).toMatch(locale === "ar" ? /اختياري/ : /optional/);
      expect(html).toContain('class="is-optional"');
      expect(html.match(/class="is-optional"/g)).toHaveLength(2);

      const steps = howTo(html);
      expect(steps).toHaveLength(7);
      steps.forEach((step, index) => {
        expect(step["@type"]).toBe("HowToStep");
        expect(step.position).toBe(index + 1);
        expect(step.name).toBe(titles[index]);
        expect(step.text).toBe(bodies[index]);
      });

      const slaAt = html.indexOf('id="sla"');
      const numberAt = html.indexOf('id="number"');
      const sla = html.slice(slaAt, numberAt);
      expect(sla).toContain(siteNumbers.sla);
      expect(sla).toContain("5:00");
      expect(sla).toContain('class="sla-clock tnum"');

      expect(html).toContain('class="lead-flow"');
      expect(html).toContain('class="faq-list"');
      expect(html).toContain('class="faq-item"');
      expect(html).not.toContain("<details");
      expect(html.toLowerCase()).not.toContain("encrypted at rest");
      for (const name of ["wati", "respond.io", "kendal", "tend", "conversure"]) {
        expect(html.toLowerCase()).not.toContain(name);
      }
    }
  });

  it("keeps the seven setup titles in onboarding order", () => {
    SETUP.forEach((title, index) => expect(slot("en", `hiw.setup.s${index + 1}.t`)).toBe(title));
    SETUP_AR.forEach((title, index) => expect(slot("ar", `hiw.setup.s${index + 1}.t`)).toBe(title));
  });

  it("leaves the home hero on Stop losing leads to slow replies.", () => {
    expect(slot("en", "home.s03.h1")).toBe("Stop losing leads to slow replies.");
    const home = renderToStaticMarkup(createElement(Home, { locale: "en" }));
    expect(home).toContain("Stop losing leads to slow replies.");
    expect(home).not.toContain("How Sabbaq's WhatsApp lead desk works");
  });
});
