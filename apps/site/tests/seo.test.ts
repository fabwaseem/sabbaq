import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { allDocuments, bySlug, hubCopy, pathFor, publishedIn, publishedLocales, relatedFaqs, renderedBlob } from "@/content/seo";
import sitemap from "@/app/sitemap";
import { Nav } from "@/components/chrome/Nav";
import { Footer } from "@/components/chrome/Footer";
import { DocPage } from "@/components/content/DocPage";
import { HubPage } from "@/components/content/HubPage";
import { brand } from "@/lib/brand-facts";
import { getCopy } from "@/lib/copy";
import { llmsText } from "@/lib/llms";
import { plain } from "@/components/content/Rich";
import { pricingFaqs, slot } from "@/lib/deck";
import { AI_CRAWLERS, homeGraph, languageSwitchHref, pageMetadata, pricingGraph, robotsPolicy } from "@/lib/seo";
import { decideAppLinks, decideIndexing, DEFAULT_APP_URL, PRODUCTION_SITE_URL, siteConfig } from "../site.config";
import { legalDoc, legalMode } from "@/content/legal";
import { Pricing } from "@/components/home/Pricing";
import { LegalPage } from "@/components/content/LegalPage";
import { isProductHref, signupHref, site, validApp } from "@/lib/config";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { foundingScope, siteNumbers } from "@/lib/site-numbers";
import { pricingCopy } from "@/lib/plans";

const WRITER_NOTES = [
  /\bdo not use\b/i,
  /\balways give\b/i,
  /\bgive it the\b/i,
  /\btreat it as\b/i,
  /\bnote:/i,
  /\btodo\b/i,
  /\bsay ["“«]/i,
  /قولوا/,
  /اذكروا/,
  /لا تستخدموا/,
  /\bre-read\b/i,
  /أعيدوا قراءتها/,
  /\bopen wati\b/i,
  /افتحوا صفحة/,
  /\bdo not print\b/i,
  /\bdo not quote\b/i,
  /\bdo not name\b/i,
  /\bdo not publish\b/i,
  /\bdo not imply\b/i,
  /\bdo not offer\b/i,
  /\bdo not state\b/i,
  /\bdo not present\b/i,
  /\bdo not add\b/i,
];

const PUBLISHED = ["F1", "F4", "F5", "F8", "F9", "F10", "F18"];
const PUBLISHED_COMPARE = ["C7", "C8", "C9", "C10"];

describe("page status", () => {
  it("publishes only the cleared English FAQs with no open checks", () => {
    const published = allDocuments()
      .filter((doc) => doc.kind === "faq" && doc.en.status === "published")
      .map((doc) => doc.id)
      .sort();
    expect(published).toEqual([...PUBLISHED].sort());
    const compared = allDocuments()
      .filter((doc) => doc.kind === "compare" && doc.en.status === "published")
      .map((doc) => doc.id)
      .sort();
    expect(compared).toEqual([...PUBLISHED_COMPARE].sort());
    for (const doc of allDocuments()) {
      if (doc.en.status === "published") expect(doc.verify).toEqual([]);
    }
  });

  it("keeps unpublished Arabic pages in draft and publishes the four compare pages", () => {
    const publishedArabicCompare = ["C7", "C8", "C9", "C10"];
    for (const doc of allDocuments()) {
      expect(doc.ar.status).toBe(publishedArabicCompare.includes(doc.id) ? "published" : "draft");
    }
    for (const id of ["F6", "F15", "F17"]) {
      expect(allDocuments().find((doc) => doc.id === id)?.en.status).toBe("draft");
    }
    expect(hubCopy("faq", "ar").status).toBe("published");
    expect(hubCopy("compare", "en").status).toBe("published");
    expect(hubCopy("compare", "ar").status).toBe("published");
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
    const arFaqs = [
      "reply-time-property-finder-bayut-leads",
      "whatsapp-property-enquiries-dubai",
      "ai-assistant-reply-buyers-arabic",
      "does-meta-charge-for-ai-replies-whatsapp",
      "what-is-shadow-mode-ai-whatsapp",
      "route-property-leads-by-area-language",
      "ai-assistant-wrong-answer-guardrails",
    ];
    for (const slug of arFaqs) expect(urls.some((url) => url.endsWith(`/ar/faq/${slug}`))).toBe(true);
    expect(urls.some((url) => url.includes("/ar/faq/agents-personal-whatsapp"))).toBe(false);
    expect(urls.some((url) => url.includes("cost-of-unanswered-property-leads"))).toBe(false);
    expect(urls.some((url) => url.endsWith("/en/compare"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/en/compare/sabbaq-vs-tend"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/en/compare/sabbaq-vs-conversure"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/en/compare/sabbaq-vs-kendal-ai"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/en/compare/sabbaq-vs-ai-agency"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/ar/compare"))).toBe(true);
    for (const slug of ["sabbaq-vs-tend", "sabbaq-vs-conversure", "sabbaq-vs-kendal-ai", "sabbaq-vs-ai-agency"]) {
      expect(urls.some((url) => url.endsWith(`/ar/compare/${slug}`))).toBe(true);
    }
    expect(urls.some((url) => url.includes("sabbaq-vs-custom-whatsapp"))).toBe(false);
    expect(urls.some((url) => url.includes("sabbaq-vs-whatsapp-chatbot"))).toBe(false);
    const tend = entries.find((entry) => entry.url.endsWith("/en/compare/sabbaq-vs-tend"));
    expect(tend?.alternates?.languages).toMatchObject({
      en: expect.stringContaining("/en/compare/sabbaq-vs-tend"),
      ar: expect.stringContaining("/ar/compare/sabbaq-vs-tend"),
      "x-default": expect.stringContaining("/en/compare/sabbaq-vs-tend"),
    });
    expect(urls.some((url) => url.includes("sabbaq-vs-wati"))).toBe(false);
    expect(urls.some((url) => url.includes("sabbaq-vs-respond-io"))).toBe(false);
    expect(urls.some((url) => url.includes("sabbaq-vs-propspace"))).toBe(false);
    const published = entries.find((entry) => entry.url.endsWith("/en/faq/what-is-shadow-mode-ai-whatsapp"));
    const languages = published?.alternates?.languages ?? {};
    expect(languages.en).toEqual(expect.stringContaining("/en/faq/what-is-shadow-mode-ai-whatsapp"));
    expect(languages.ar).toEqual(expect.stringContaining("/ar/faq/what-is-shadow-mode-ai-whatsapp"));
    expect(languages["x-default"]).toEqual(expect.stringContaining("/en/faq/what-is-shadow-mode-ai-whatsapp"));
    const home = entries.find((entry) => entry.url.endsWith("/en"));
    expect(home?.alternates?.languages).toMatchObject({
      en: expect.stringMatching(/\/en$/),
      ar: expect.stringMatching(/\/ar$/),
      "x-default": expect.stringMatching(/\/en$/),
    });
  });

  it("omits the Arabic alternate on an English-only page and sends the language switch home", () => {
    const doc = allDocuments().find((item) => item.slug === "what-is-shadow-mode-ai-whatsapp");
    expect(doc).toBeTruthy();
    const locales = publishedLocales(doc!);
    expect(locales).toEqual(["en"]);
    const meta = pageMetadata({
      locale: "en",
      path: pathFor(doc!),
      title: doc!.en.title,
      description: doc!.en.description,
      index: true,
      locales,
    });
    expect(meta.alternates?.languages).toEqual({
      en: `/en${pathFor(doc!)}`,
      "x-default": `/en${pathFor(doc!)}`,
    });
    expect(meta.alternates?.canonical).toBe(`/en${pathFor(doc!)}`);
    expect(meta.openGraph?.alternateLocale).toBeUndefined();
    const href = languageSwitchHref("en", pathFor(doc!), locales.includes("ar"));
    expect(href).toBe("/ar");
    const html = renderToStaticMarkup(
      createElement(Nav, { locale: "en", copy: getCopy("en"), suffix: pathFor(doc!), langHref: href }),
    );
    expect(html).toContain('href="/ar"');
    expect(html).not.toContain(`href="/ar${pathFor(doc!)}"`);
    expect(html).toContain('href="/en/pricing"');
    expect(html).toContain('href="/en/how-it-works"');
    expect(html).not.toContain("/compare");
    const foot = renderToStaticMarkup(
      createElement(Footer, { locale: "en", copy: getCopy("en"), suffix: pathFor(doc!), langHref: href }),
    );
    expect(foot).toContain('href="/ar"');
    expect(foot).not.toContain(`href="/ar${pathFor(doc!)}"`);
    expect(foot).toContain('href="/en/pricing"');
    const home = renderToStaticMarkup(createElement(Nav, { locale: "en", copy: getCopy("en") }));
    expect(home).not.toContain('href="#request"');
    expect(home).not.toContain('href="/en#request"');
    expect(home).toContain('href="/en/pricing"');
    if (site.appLinksEnabled) {
      expect(home).toContain("/signup?locale=en");
    } else {
      expect(home).toContain('href="/en/book"');
      expect(home).toContain(slot("en", "home.s02.demo"));
      expect(home).not.toMatch(/\/signup|\/login|app\.getsabbaq\.com/);
    }
  });

  it("lists pricing and published legal pages with hreflang", () => {
    const entries = sitemap();
    const urls = entries.map((entry) => entry.url);
    expect(urls.some((url) => url.endsWith("/en/pricing"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/ar/pricing"))).toBe(true);
    for (const kind of ["privacy", "terms", "refund", "dpa", "cookies"]) {
      expect(urls.some((url) => url.endsWith(`/en/${kind}`))).toBe(true);
      expect(urls.some((url) => url.endsWith(`/ar/${kind}`))).toBe(true);
    }
    for (const entry of entries) expect(entry.lastModified).toBeInstanceOf(Date);
    const pricing = entries.find((entry) => entry.url.endsWith("/en/pricing"));
    expect(pricing?.alternates?.languages).toMatchObject({
      en: expect.stringMatching(/\/en\/pricing$/),
      ar: expect.stringMatching(/\/ar\/pricing$/),
      "x-default": expect.stringMatching(/\/en\/pricing$/),
    });
  });

  it("publishes every legal page and links all five from the footer", () => {
    expect(legalMode()).toBe("published");
    const refund = legalDoc("refund", "en");
    expect(refund.title).toBe("Guarantee & Refund Terms");
    expect(refund.effective).toBe("2026-10-11");
    expect(refund.html).toContain('id="guarantee"');
    expect(refund.html).toContain("Email leads count only once Meta has approved");
    expect(refund.html).toContain("<ul><li>");
    expect(refund.toc.length).toBeGreaterThan(3);
    expect(legalDoc("refund", "ar").html).toContain("ولا يُحتسب العملاء المحتملون عبر البريد الإلكتروني إلا بعد أن توافق Meta");
    expect(legalDoc("terms", "ar").html.length).toBeGreaterThan(0);
    for (const locale of ["en", "ar"] as const) {
      const foot = renderToStaticMarkup(createElement(Footer, { locale, copy: getCopy(locale) }));
      for (const kind of ["refund", "terms", "privacy", "dpa", "cookies"]) {
        expect(foot).toContain(`href="/${locale}/${kind}"`);
      }
      expect(foot).toContain(locale === "ar" ? "دبي، الإمارات العربية المتحدة" : "Dubai, United Arab Emirates");
      expect(foot).not.toContain(locale === "ar" ? "لاهور" : "Lahore");
      expect(foot).toContain('href="/llms.txt"');
    }
  });

  it("points trial buttons at app signup with the locale", () => {
    expect(decideAppLinks(undefined)).toBe(false);
    expect(decideAppLinks("")).toBe(false);
    expect(decideAppLinks("false")).toBe(false);
    expect(decideAppLinks("1")).toBe(false);
    expect(decideAppLinks("true")).toBe(true);
    expect(siteConfig.appLinksEnabled).toBe(decideAppLinks());
    expect(siteConfig.appUrl).toBe(process.env.NEXT_PUBLIC_APP_URL || DEFAULT_APP_URL);
    expect(site.appUrl).toBe(validApp(siteConfig.appUrl));
    const dockerfile = readFileSync("Dockerfile", "utf8");
    expect(dockerfile).toContain("NEXT_PUBLIC_APP_LINKS_ENABLED");
    expect(dockerfile).toContain("NEXT_PUBLIC_APP_URL");
    expect(signupHref("en", DEFAULT_APP_URL)).toBe(`${DEFAULT_APP_URL}/signup?locale=en`);
    expect(signupHref("ar", "https://app.example.com")).toBe("https://app.example.com/signup?locale=ar");
    expect(validApp("javascript:alert(1)")).toBe(DEFAULT_APP_URL);
    expect(validApp("http://evil.example")).toBe(DEFAULT_APP_URL);
    expect(validApp("http://localhost:3000/x")).toBe("http://localhost:3000");
    expect(isProductHref("https://app.getsabbaq.com/signup?locale=en")).toBe(true);
    expect(isProductHref("https://app.getsabbaq.com/login")).toBe(true);
    expect(isProductHref("/signup")).toBe(true);
    expect(isProductHref("/login")).toBe(true);
    expect(isProductHref("/en/pricing")).toBe(false);
    expect(isProductHref("/en/book")).toBe(false);
    for (const locale of ["en", "ar"] as const) {
      const html = renderToStaticMarkup(createElement(Pricing, { locale }));
      expect(html).toContain(`href="/${locale}/refund"`);
      if (site.appLinksEnabled) {
        expect(html).toContain(`/signup?locale=${locale}`);
      } else {
        expect(html).not.toMatch(/\/signup|\/login|app\.getsabbaq\.com/);
        expect(html).toContain(pricingCopy(locale).demoCta);
        expect(html).toContain(`href="/${locale}/book"`);
        expect(html).not.toContain(pricingCopy(locale).trialCta);
      }
    }
  });

  it("publishes one USD offer per plan and a FAQ that matches the page", () => {
    const names = {
      en: ["Starter", "Growth", "Scale", "Enterprise"],
      ar: ["الأساسية", "النمو", "التوسّع", "المؤسسات"],
    };
    for (const locale of ["en", "ar"] as const) {
      const graph = pricingGraph("https://example.test", locale);
      expect(JSON.stringify(graph)).not.toContain("aggregateRating");
      const app = graph.find((node) => node["@type"] === "SoftwareApplication");
      const offers = app?.offers as {
        name: string;
        price: string;
        priceCurrency: string;
        priceSpecification: Record<string, unknown>;
      }[];
      expect(offers.map((offer) => offer.price)).toEqual(["199", "399", "799", "1349"]);
      expect(offers.map((offer) => offer.name)).toEqual(names[locale]);
      for (const offer of offers) {
        expect(offer.priceCurrency).toBe("USD");
        expect(offer.priceSpecification).toMatchObject({
          "@type": "UnitPriceSpecification",
          price: offer.price,
          priceCurrency: "USD",
          valueAddedTaxIncluded: false,
          billingDuration: "P1M",
        });
      }
      const faqs = pricingFaqs(locale);
      const faq = graph.find((node) => node["@type"] === "FAQPage");
      const entities = faq?.mainEntity as { name: string; acceptedAnswer: { text: string } }[];
      expect(entities.map((item) => item.name)).toEqual(faqs.map((item) => item.q));
      expect(entities.map((item) => item.acceptedAnswer.text)).toEqual(faqs.map((item) => plain(item.a)));
      const page = renderToStaticMarkup(createElement(Pricing, { locale }));
      const pageText = page.replace(/<[^>]+>/g, "");
      for (const item of faqs) {
        expect(page).toContain(item.q);
        expect(pageText).toContain(plain(item.a));
      }
      const crumbs = graph.find((node) => node["@type"] === "BreadcrumbList");
      const items = crumbs?.itemListElement as { name: string }[];
      expect(items.map((item) => item.name)).toEqual(locale === "ar" ? ["الرئيسية", "الأسعار"] : ["Home", "Pricing"]);
    }
    const home = homeGraph("https://example.test");
    expect(JSON.stringify(home)).not.toContain("aggregateRating");
    const homeOffers = (home.find((node) => node["@type"] === "SoftwareApplication")?.offers ?? []) as {
      name: string;
      price: string;
    }[];
    expect(homeOffers.map((offer) => offer.price)).toEqual(["199", "399", "799", "1349"]);
    expect(homeOffers.map((offer) => offer.name)).toEqual(names.en);
    const homeAr = homeGraph("https://example.test", "ar");
    const homeArOffers = (homeAr.find((node) => node["@type"] === "SoftwareApplication")?.offers ?? []) as {
      name: string;
    }[];
    expect(homeArOffers.map((offer) => offer.name)).toEqual(names.ar);
  });

  it("publishes the English comparison pages with FAQ and breadcrumb markup", () => {
    const hub = hubCopy("compare", "en");
    expect(hub.title.length).toBeLessThanOrEqual(60);
    expect(hub.description.length).toBeLessThanOrEqual(155);
    const hubHtml = renderToStaticMarkup(createElement(HubPage, { locale: "en", kind: "compare" }));
    expect(hubHtml).toContain("How Sabbaq compares");
    if (!site.appLinksEnabled) {
      expect(hubHtml).not.toMatch(/\/signup|\/login|app\.getsabbaq\.com/);
      expect(hubHtml).toContain('href="/en/pricing"');
    }
    expect(hubHtml).not.toContain('"@type":"FAQPage"');
    expect(hubHtml).toContain("BreadcrumbList");
    expect(hubHtml).not.toContain("sabbaq-vs-respond-io");
    expect(hubHtml).not.toContain("sabbaq-vs-propspace");
    expect(hubHtml).not.toContain("[VERIFY");
    for (const slug of ["sabbaq-vs-tend", "sabbaq-vs-conversure", "sabbaq-vs-kendal-ai", "sabbaq-vs-ai-agency"]) {
      const doc = allDocuments().find((item) => item.slug === slug);
      expect(doc?.en.status).toBe("published");
      expect(doc?.ar.status).toBe("published");
      const arHtml = renderToStaticMarkup(createElement(DocPage, { locale: "ar", doc: doc! }));
      expect(arHtml).toContain("وسيط");
      expect(arHtml).not.toContain("متوسط");
      expect(arHtml).not.toContain("شات بوت");
      const meta = pageMetadata({
        locale: "ar",
        path: pathFor(doc!),
        title: doc!.ar.title,
        description: doc!.ar.description,
        index: true,
        locales: publishedLocales(doc!),
      });
      expect(meta.alternates?.languages).toMatchObject({
        en: `/en${pathFor(doc!)}`,
        ar: `/ar${pathFor(doc!)}`,
        "x-default": `/en${pathFor(doc!)}`,
      });
      expect(meta.robots).toMatchObject({ index: true });
      expect(doc!.en.title.length).toBeLessThanOrEqual(60);
      expect(doc!.en.description.length).toBeLessThanOrEqual(155);
      const html = renderToStaticMarkup(createElement(DocPage, { locale: "en", doc: doc! }));
      expect(html).toContain("FAQPage");
      expect(html).toContain("BreadcrumbList");
      expect(html).toContain("Last checked");
      expect(html).not.toContain('"@type":"Product"');
      expect(html).not.toContain('"@type":"Review"');
      expect(html).not.toContain("aggregateRating");
      expect(html).not.toContain("[VERIFY");
      expect(html).not.toContain("/en/blog/");
      expect(html).not.toContain("/en/property-finder-bayut-leads");
      expect(html).toContain("/en/faq/reply-time-property-finder-bayut-leads");
      expect(html).toContain("/en/faq/what-is-shadow-mode-ai-whatsapp");
      expect(html).toContain('href="/en/pricing"');
    }
  });

  it("keeps writer instructions out of rendered copy", () => {
    for (const doc of allDocuments()) {
      for (const locale of ["en", "ar"] as const) {
        const blob = renderedBlob(doc, locale);
        for (const pattern of WRITER_NOTES) {
          expect(blob, `${doc.id} ${locale} ${pattern}`).not.toMatch(pattern);
        }
      }
    }
    for (const kind of ["faq", "compare"] as const) {
      for (const locale of ["en", "ar"] as const) {
        const hub = hubCopy(kind, locale);
        const blob = [hub.title, hub.description, hub.h1, hub.lede].join("\n");
        for (const pattern of WRITER_NOTES) {
          expect(blob, `${kind} ${locale} ${pattern}`).not.toMatch(pattern);
        }
      }
    }
  });

  it("builds llms.txt from the shared brand facts and published pages only", () => {
    const text = llmsText("https://example.test");
    expect(text).toContain(brand.nameAr);
    expect(text).toContain(brand.description);
    expect(text).toContain(brand.audience);
    expect(text).toContain("Dubai, United Arab Emirates");
    expect(text).not.toContain("Lahore");
    expect(text).not.toContain("Waseem");
    expect(text).toContain("/en/refund");
    expect(text).toContain("/ar/cookies");
    expect(text).not.toContain("Google Sheets");
    expect(text).toContain("Location: Dubai, United Arab Emirates");
    expect(text).toContain("/en/faq/does-meta-charge-for-ai-replies-whatsapp");
    expect(text).not.toContain("is-ai-whatsapp-assistant-legal");
    expect(text).not.toContain("[VERIFY]");
    const linked = [...text.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]);
    expect(linked.length).toBeGreaterThan(10);
    for (const url of linked) {
      expect(url.startsWith("https://example.test/"), url).toBe(true);
    }
    const org = homeGraph("https://example.test").find((node) => node["@type"] === "Organization");
    expect(org?.name).toBe(brand.name);
    expect(org?.alternateName).toBe(brand.nameAr);
    expect(org?.sameAs).toEqual([
      "https://www.linkedin.com/company/getsabbaq/",
      "https://www.instagram.com/getsabbaq/",
      "https://www.youtube.com/@getsabbaq",
      "https://www.tiktok.com/@getsabbaq",
      "https://www.facebook.com/getsabbaq",
    ]);
    expect(org?.sameAs).toEqual([...brand.sameAs]);
    expect(org?.areaServed).toBe("Dubai, United Arab Emirates");
    expect(org).not.toHaveProperty("address");
    expect(JSON.stringify(org)).not.toContain("Dubai Marina");
    expect(text).toContain("Dubai, United Arab Emirates");
    expect(text).not.toContain("Lahore");
    expect(text).not.toContain("Waseem");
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

  it("keeps the ten live EN FAQ sentences and founding scope on the published pages", () => {
    const shadow = allDocuments().find((doc) => doc.slug === "what-is-shadow-mode-ai-whatsapp")!;
    const guard = allDocuments().find((doc) => doc.slug === "ai-assistant-wrong-answer-guardrails")!;
    const arabic = allDocuments().find((doc) => doc.slug === "ai-assistant-reply-buyers-arabic")!;
    const reply = allDocuments().find((doc) => doc.slug === "reply-time-property-finder-bayut-leads")!;
    const blob = [shadow, guard, arabic, reply].map((doc) => JSON.stringify(doc.en)).join("\n");
    expect(blob).not.toContain("Sabbaq's 14-day trial runs this way");
    expect(blob).not.toContain("From day 8 you can let it reply after hours");
    expect(blob).not.toContain("covers the first paid month");
    expect(blob).not.toContain("Shadow mode covers the 14-day trial");
    expect(blob).not.toContain("During the 14-day shadow-mode trial");
    expect(blob).not.toContain("native-speaker review");
    expect(blob).not.toContain("in the first paid month, or that month is refunded");
    expect(blob).not.toContain("in the first paid month is not under five minutes, that month is refunded");
    const shadowMeta =
      "Shadow mode: the assistant drafts every reply and nothing reaches the buyer until an agent approves it. The 7-day trial needs a card and charges nothing.";
    expect(shadow.en.description).toBe(shadowMeta);
    expect(shadow.en.description.length).toBeLessThanOrEqual(155);
    const shadowHtml = renderToStaticMarkup(createElement(DocPage, { locale: "en", doc: shadow }));
    expect(shadowHtml).toContain(shadowMeta);
    expect(shadowHtml).toContain("Every plan includes the same 7 days.");
    expect(shadowHtml).not.toContain("Sabbaq's 14-day trial runs this way");
    expect(shadowHtml).not.toContain("an agent approves every draft. 14-day trial");
    const shadowMetaTags = pageMetadata({
      locale: "en",
      path: "/faq/what-is-shadow-mode-ai-whatsapp",
      title: shadow.en.title,
      description: shadow.en.description,
      index: true,
    });
    expect(shadowMetaTags.description).toBe(shadowMeta);
    expect(shadowMetaTags.openGraph?.description).toBe(shadowMeta);
    expect(shadowMetaTags.twitter?.description).toBe(shadowMeta);
    expect(shadow.en.answer).toContain("7 days on every plan");
    expect(shadow.en.sections[0].paragraphs[1]).toContain('href="/en/refund#guarantee"');
    expect(shadow.lastChecked).toBe("2026-10-11");
    const hub = renderToStaticMarkup(createElement(HubPage, { locale: "en", kind: "faq" }));
    expect(hub).toContain("7 days on every plan, with a card and no charge");
    const shadowAr = renderToStaticMarkup(createElement(DocPage, { locale: "ar", doc: bySlug(shadow.slug)! }));
    expect(shadowAr).toContain("تجربة سبّاق 7 أيام في كل باقة");
    expect(shadowAr).toContain("وسيط الرد الأول");
    expect(shadowAr).not.toContain("تجربة القياسية: 5 وكلاء");
    expect(hub).toContain("2026-10-10");
  });

  it("keeps متوسط for a market average and وسيط for the guarantee median", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(json|ts|tsx)$/.test(name)) files.push(path);
      }
    };
    walk("src");
    const blob = files.map((path) => readFileSync(path, "utf8")).join("\n");
    expect(blob).toContain("وسيط");
    expect(blob).not.toContain("30 days' notice");
    expect(blob).not.toContain("إشعار 30");
    expect(blob.replaceAll("No agent cap during the founding trial", "")).not.toContain("No agent cap during the trial");
    for (const part of blob.split("متوسط").slice(1)) {
      expect(["اً", " دبي", " للسوق", " سوق"].some((suffix) => part.startsWith(suffix)), part.slice(0, 24)).toBe(true);
    }
  });

  it("states founding scope from config and keeps compare pages in the footer only", () => {
    expect(foundingScope("en")).toBe(
      `the first ${siteNumbers.founding.total} brokerages or until ${siteNumbers.founding.endsLabel.en}, whichever comes first`,
    );
    const pricing = renderToStaticMarkup(createElement(Pricing, { locale: "en" }));
    expect(pricing).toContain("7-day trial on every plan");
    expect(pricing).not.toContain(siteNumbers.founding.endsLabel.en);
    expect(pricing).not.toContain("free custom CRM integration");
    expect(pricing.toLowerCase()).not.toContain("limited time");
    expect(pricing).toContain("cancel any time");
    expect(pricing).toContain("with no notice");
    expect(pricing).not.toContain("30 days' notice");
    expect(pricing).not.toContain("Founding:");
    expect(pricing).not.toContain("No agent cap");
    expect(pricing).toContain("Up to 5 agents, 1 number and 100 conversations on the 7-day trial");
    expect(pricing).toContain("the trial includes 1 number and 100 conversations");
    expect(pricing).toContain("soft cap: replies continue");
    expect(pricing).toContain("A trial is emailed once, at 100%");
    expect(pricing).toContain("Paid plans are emailed at 80% and at 100%");
    expect(pricing).toContain("Prices are in US dollars and exclude VAT");
    expect(pricing).not.toContain("3.6725");
    expect(pricing).not.toContain("bank transfer fees");
    const pricingAr = renderToStaticMarkup(createElement(Pricing, { locale: "ar" }));
    expect(pricingAr).toContain("الإلغاء في أي وقت");
    expect(pricingAr).toContain("دون إشعار مسبق");
    expect(pricingAr).not.toContain("إشعار 30");
    expect(pricingAr).not.toContain("التجربة التأسيسية");
    expect(pricingAr).toContain("7 أيام");
    expect(pricingAr).toContain('href="mailto:hello@getsabbaq.com"');
    expect(pricingAr).toContain("<!--email_off-->");
    expect(pricingAr).toContain("<!--/email_off-->");
    const replyAr = renderToStaticMarkup(
      createElement(DocPage, {
        locale: "ar",
        doc: bySlug("reply-time-property-finder-bayut-leads")!,
      }),
    );
    expect(replyAr).toContain("«الوسيط المتجاوب»");
    expect(replyAr).not.toContain("Responsive Broker");
    expect(replyAr).toContain("لا متوسط للسوق");
    expect(replyAr).toContain("ليس متوسطاً حالياً للسوق");
    expect(pricingAr).not.toContain("دون حد لعدد الوكلاء خلال التجربة");
    expect(pricingAr).toContain("بالدولار الأمريكي");
    expect(pricingAr).not.toContain("مبالغ الدولار تقريبية");
    expect(pricingAr).not.toContain("رسوم التحويل البنكي");
    const pricingMeta = slot("en", "pricing.seo.meta");
    const pricingMetaAr = slot("ar", "pricing.seo.meta");
    expect(pricingMeta).toBe(
      "From $199/month per office. Free setup, 7-day trial on every plan, Meta fees at cost. Median reply under 5 min or your month back.",
    );
    expect([...pricingMeta].length).toBeLessThanOrEqual(155);
    expect(pricingMetaAr).toContain("7 أيام");
    expect(pricingMetaAr).not.toContain("للتأسيس");
    expect(pricingMetaAr).toContain("وسيط");
    expect([...pricingMetaAr].length).toBeLessThanOrEqual(155);
    expect(pricingCopy("en").description).toBe(pricingMeta);
    expect([...pricingCopy("en").description].length).toBeLessThanOrEqual(155);
    expect(readFileSync("src/lib/plans.ts", "utf8")).not.toContain("Google Sheets");
    expect(readFileSync("src/lib/plans.ts", "utf8")).not.toContain("Automatic email");
    const nav = renderToStaticMarkup(createElement(Nav, { locale: "en", copy: getCopy("en") }));
    const foot = renderToStaticMarkup(createElement(Footer, { locale: "en", copy: getCopy("en") }));
    expect(nav).not.toContain("/compare");
    expect(foot).toContain('href="/en/compare"');
    const faq = allDocuments().find((doc) => doc.slug === "what-is-shadow-mode-ai-whatsapp")!;
    const article = renderToStaticMarkup(createElement(DocPage, { locale: "en", doc: faq }));
    expect(article).not.toContain("/compare/");
    for (const doc of allDocuments().filter((item) => item.kind === "compare" && item.en.status === "published")) {
      expect(doc.lastChecked).toBeTruthy();
      expect(doc.en.checkedNote?.toLowerCase()).toContain("checked");
      expect(doc.en.sources.length).toBeGreaterThan(0);
      for (const source of doc.en.sources) {
        expect(source.href.startsWith("https://") || source.href.startsWith("/")).toBe(true);
        expect(source.label.toLowerCase()).toContain("checked");
      }
    }
  });

  it("reopens cookie settings from the cookies page and the footer", () => {
    const cookies = renderToStaticMarkup(createElement(LegalPage, { kind: "cookies", locale: "en" }));
    expect(cookies).toContain("Cookie settings");
    expect(cookies).toContain("cookie-settings");
    const previous = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-XFVC7XBS9S";
    try {
      const foot = renderToStaticMarkup(createElement(Footer, { locale: "en", copy: getCopy("en") }));
      expect(foot).toContain("Cookie settings");
    } finally {
      if (previous === undefined) delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
      else process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = previous;
    }
  });
});
