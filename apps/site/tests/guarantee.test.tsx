import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GuaranteePage, { generateMetadata } from "@/app/[locale]/guarantee/page";
import { Home } from "@/components/home/Home";
import deckJson from "@/content/deck.json";
import { site } from "@/lib/config";
import { slot } from "@/lib/deck";

const deck = deckJson as { id: string; en: string; ar: string; removed: boolean }[];
const guarIds = deck.filter((row) => row.id.startsWith("guar.")).map((row) => row.id);

const competitors = ["Wati", "Respond.io", "Kendal", "Tend", "Conversure", "Whaticket", "Twilio"];

function visible(html: string): string {
  return html
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"');
}

describe("reply-time guarantee page", () => {
  it("uses every guar slot and keeps the home hero", () => {
    const source = readFileSync("src/app/[locale]/guarantee/page.tsx", "utf8");
    expect(guarIds.length).toBe(45);
    for (const id of guarIds) {
      const dotted = id.match(/^(guar\.(?:m|ex))\.\d+$/);
      const numbered = id.match(/^(guar\.c\.[yn])\d+$/);
      if (dotted) expect(source).toContain(`\`${dotted[1]}.\${n}\``);
      else if (numbered) expect(source).toContain(`\`${numbered[1]}\${n}\``);
      else expect(source).toContain(`"${id}"`);
    }
    expect(source.match(/guar\.ex\.h2/g)?.length).toBe(1);
    expect(slot("en", "home.s03.h1")).toBe("Stop losing leads to slow replies.");
    expect(slot("ar", "home.s03.h1")).toBe("لا تخسروا عميلاً بسبب ردٍّ متأخر.");
    const home = renderToStaticMarkup(createElement(Home, { locale: "en" }));
    expect(home).toContain("Stop losing leads to slow replies.");
    expect(readFileSync("src/app/[locale]/layout.tsx", "utf8")).toContain('dir={locale === "ar" ? "rtl" : "ltr"}');
  });

  it("renders the measure diagram, claim steps, exclusions and refund link in both locales", async () => {
    for (const locale of ["en", "ar"] as const) {
      const html = visible(renderToStaticMarkup(await GuaranteePage({ params: Promise.resolve({ locale }) })));
      const meta = await generateMetadata({ params: Promise.resolve({ locale }) });
      expect(meta.title).toBe(slot(locale, "guar.seo.title"));
      expect(meta.description).toBe(slot(locale, "guar.seo.meta"));
      expect(html).toContain(`id="measure"`);
      expect(html).toContain('class="guarantee"');
      expect(html).toContain('class="measure-steps"');
      expect(html).toContain('class="measure-email"');
      expect(html.indexOf('class="measure-steps"')).toBeLessThan(html.indexOf('class="measure-email"'));
      expect(html).toContain(slot(locale, "guar.m.email"));
      expect(html).toContain(slot(locale, "guar.m.1"));
      expect(html).toContain(slot(locale, "guar.m.2"));
      expect(html).toContain(slot(locale, "guar.m.3"));
      expect(html).toContain('class="claim-steps"');
      expect(html).toContain('class="exclusions"');
      for (const n of [1, 2, 3, 4, 5, 6, 7]) expect(html).toContain(slot(locale, `guar.c.n${n}`));
      expect(html).toContain("hello@getsabbaq.com");
      expect(html).toContain(`href="/${locale}/refund"`);
      expect(html).not.toContain(`href="/${locale}/refund#`);
      expect(html.split(slot(locale, "guar.ex.h2")).length - 1).toBe(1);
      if (site.appLinksEnabled) {
        expect(html).toContain(slot(locale, "guar.cta"));
      } else {
        expect(html).toContain(slot(locale, "home.s02.demo"));
        expect(html).toContain(slot(locale, "guar.close.cta").split(" · ")[1]);
        expect(html).not.toContain(slot(locale, "guar.cta"));
        expect(html).not.toMatch(/\/signup|\/login|app\.getsabbaq\.com/);
      }
      expect(html).toContain(slot(locale, "guar.badge"));
      for (const name of competitors) expect(html).not.toContain(name);
    }
    const ar = visible(renderToStaticMarkup(await GuaranteePage({ params: Promise.resolve({ locale: "ar" }) })));
    expect(ar).toContain("وسيط");
    expect(ar).not.toContain("متوسط");
    expect(ar).toContain("تُحتسب رسائل البوابات المحوّلة بعد موافقة Meta على التعريف: من وصول البريد إلى أول رسالة واتساب.");
  });
});
