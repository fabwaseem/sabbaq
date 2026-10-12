import type { Metadata, MetadataRoute } from "next";
import { plain } from "@/components/content/Rich";
import { brand } from "./brand-facts";
import { pricingFaqs, slot } from "./deck";
import { PLAN_PRICE, pricingCopy } from "./plans";
import type { Locale } from "./config";
import { site } from "./config";

export const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "PerplexityBot",
  "ClaudeBot",
  "Google-Extended",
  "Applebot-Extended",
  "Bingbot",
] as const;

export function robotsPolicy(indexing: boolean, siteUrl: string): MetadataRoute.Robots {
  if (!indexing) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: [{ userAgent: "*", allow: "/" }, ...AI_CRAWLERS.map((userAgent) => ({ userAgent, allow: "/" }))],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}

const OG = { en: "/og-image.png", ar: "/og-image-ar.png" } as const;
const OG_LOCALE = { en: "en_AE", ar: "ar_AE" } as const;

export function normalizePath(path: string): string {
  if (path === "" || path === "/") return "";
  return path.startsWith("/") ? path : `/${path}`;
}

/** hreflang entries for locales that are actually published. x-default is English when it exists. */
export function alternateLanguages(path: string, locales: readonly Locale[]): Record<string, string> {
  const languages: Record<string, string> = {};
  for (const locale of locales) languages[locale] = `/${locale}${path}`;
  if (locales.includes("en")) languages["x-default"] = `/en${path}`;
  else if (locales.length) languages["x-default"] = `/${locales[0]}${path}`;
  return languages;
}

/** Language switch. A missing counterpart goes to that locale's home page, which is published. */
export function languageSwitchHref(locale: Locale, path: string, counterpartPublished: boolean): string {
  const other: Locale = locale === "en" ? "ar" : "en";
  return counterpartPublished ? `/${other}${path}` : `/${other}`;
}

export function pageMetadata(input: {
  locale: Locale;
  path: string;
  title: string;
  description: string;
  index: boolean;
  /** Locales that have a published page at this path. Defaults to both, for home and legal pages. */
  locales?: readonly Locale[];
}): Metadata {
  const path = normalizePath(input.path);
  const canonical = `/${input.locale}${path}`;
  const locales = input.locales ?? (["en", "ar"] as const);
  const languages = alternateLanguages(path, locales);
  const other: Locale = input.locale === "ar" ? "en" : "ar";
  const image = OG[input.locale];
  return {
    title: input.title,
    description: input.description,
    alternates: { canonical, languages },
    robots: input.index ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: {
      type: "website",
      siteName: brand.name,
      locale: OG_LOCALE[input.locale],
      ...(locales.includes(other) ? { alternateLocale: [OG_LOCALE[other]] } : {}),
      url: canonical,
      title: input.title,
      description: input.description,
      images: [{ url: image, width: 1200, height: 630, alt: input.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: input.title,
      description: input.description,
      images: [image],
    },
  };
}

export function orgId(siteUrl: string): string {
  return `${siteUrl}/#org`;
}

export function absolute(siteUrl: string, path: string): string {
  const base = siteUrl.replace(/\/$/, "");
  if (!path || path === "/") return base;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

type GraphNode = Record<string, unknown>;

export function organizationNode(siteUrl: string): GraphNode {
  return {
    "@type": "Organization",
    "@id": orgId(siteUrl),
    name: brand.name,
    alternateName: brand.nameAr,
    url: siteUrl,
    logo: absolute(siteUrl, "/icon-512.png"),
    slogan: brand.slogan,
    description: brand.description,
    areaServed: brand.areaServed,
    knowsLanguage: ["en", "ar"],
    sameAs: [...brand.sameAs],
  };
}

export function websiteNode(siteUrl: string): GraphNode {
  return {
    "@type": "WebSite",
    "@id": `${siteUrl}/#website`,
    name: brand.name,
    alternateName: brand.nameAr,
    url: siteUrl,
    description: brand.description,
    inLanguage: ["en", "ar"],
    publisher: { "@id": orgId(siteUrl) },
  };
}

const PLAN_NAME = {
  starter: "pricing.d1.starter.name",
  growth: "pricing.d1.growth.name",
  scale: "pricing.d1.scale.name",
  enterprise: "pricing.d1.ent.name",
} as const;

export function planOffer(locale: Locale, id: keyof typeof PLAN_PRICE): GraphNode {
  const plan = pricingCopy(locale).plans.find((item) => item.id === id)!;
  const price = PLAN_PRICE[id];
  const name = slot(locale, PLAN_NAME[id]) || plan.name;
  return {
    "@type": "Offer",
    name,
    price: price.price,
    priceCurrency: "AED",
    description:
      locale === "ar"
        ? plan.from
          ? `ابتداءً من ${price.display} درهماً شهرياً`
          : `${price.display} درهماً شهرياً`
        : plan.from
          ? `From AED ${price.display} a month`
          : `AED ${price.display} a month`,
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price: price.price,
      priceCurrency: "AED",
      valueAddedTaxIncluded: false,
      billingDuration: "P1M",
    },
  };
}

export function softwareNode(siteUrl: string, locale: Locale = "en"): GraphNode {
  return {
    "@type": "SoftwareApplication",
    "@id": `${siteUrl}/#app`,
    name: brand.name,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, WhatsApp",
    description: locale === "ar" ? brand.descriptionAr : brand.description,
    publisher: { "@id": orgId(siteUrl) },
    offers: (["starter", "growth", "scale", "enterprise"] as const).map((id) => planOffer(locale, id)),
  };
}

export function breadcrumbNode(siteUrl: string, locale: Locale, crumbs: { name: string; path: string }[]): GraphNode {
  return {
    "@type": "BreadcrumbList",
    "@id": `${absolute(siteUrl, `/${locale}${crumbs[crumbs.length - 1]?.path ?? ""}`)}#breadcrumb`,
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absolute(siteUrl, `/${locale}${crumb.path}`),
    })),
  };
}

export function faqNode(input: {
  siteUrl: string;
  locale: Locale;
  path: string;
  questions: { name: string; text: string }[];
}): GraphNode {
  return {
    "@type": "FAQPage",
    "@id": `${absolute(input.siteUrl, `/${input.locale}${input.path}`)}#faq`,
    inLanguage: input.locale,
    mainEntity: input.questions.map((question) => ({
      "@type": "Question",
      name: question.name,
      acceptedAnswer: { "@type": "Answer", text: question.text },
    })),
  };
}

export function webPageNode(input: {
  siteUrl: string;
  locale: Locale;
  path: string;
  name: string;
  description: string;
  dateModified?: string;
  aboutApp?: boolean;
}): GraphNode {
  const url = absolute(input.siteUrl, `/${input.locale}${input.path}`);
  return {
    "@type": "WebPage",
    "@id": input.aboutApp ? url : `${url}#webpage`,
    url,
    name: input.name,
    description: input.description,
    inLanguage: input.locale,
    isPartOf: { "@id": `${input.siteUrl}/#website` },
    ...(input.dateModified ? { dateModified: input.dateModified } : {}),
    ...(input.aboutApp ? { about: { "@id": `${input.siteUrl}/#app` } } : {}),
  };
}

export function jsonLd(graph: GraphNode[]): string {
  // Escape "<" so the inline script cannot close early. The site CSP allows
  // 'unsafe-inline' and is not changed for this script.
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}

export function homeGraph(siteUrl: string, locale: Locale = "en"): GraphNode[] {
  return [organizationNode(siteUrl), websiteNode(siteUrl), softwareNode(siteUrl, locale)];
}

export function pricingGraph(siteUrl: string, locale: Locale): GraphNode[] {
  const copy = pricingCopy(locale);
  const path = "/pricing";
  const faqs = pricingFaqs(locale);
  return [
    softwareNode(siteUrl, locale),
    breadcrumbNode(siteUrl, locale, [
      { name: copy.home, path: "" },
      { name: slot(locale, "home.s02.nav.pricing") || copy.h1, path },
    ]),
    faqNode({
      siteUrl,
      locale,
      path,
      questions: faqs.map((item) => ({ name: item.q, text: plain(item.a) })),
    }),
  ];
}

export function indexable(published: boolean): boolean {
  return site.allowIndexing && published;
}
