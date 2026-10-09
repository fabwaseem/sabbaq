import type { Metadata, MetadataRoute } from "next";
import { brand, pilotOffer } from "./brand-facts";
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

export function pageMetadata(input: {
  locale: Locale;
  path: string;
  title: string;
  description: string;
  index: boolean;
}): Metadata {
  const path = input.path === "" || input.path === "/" ? "" : input.path.startsWith("/") ? input.path : `/${input.path}`;
  const canonical = `/${input.locale}${path}`;
  const languages = {
    en: `/en${path}`,
    ar: `/ar${path}`,
    "x-default": `/en${path}`,
  };
  const image = OG[input.locale];
  return {
    title: input.title,
    description: input.description,
    alternates: { canonical, languages },
    robots: input.index ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: {
      type: "website",
      siteName: brand.name,
      locale: input.locale === "ar" ? "ar_AE" : "en_AE",
      alternateLocale: input.locale === "ar" ? ["en_AE"] : ["ar_AE"],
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
    areaServed: brand.location,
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

export function softwareNode(siteUrl: string): GraphNode {
  return {
    "@type": "SoftwareApplication",
    "@id": `${siteUrl}/#app`,
    name: brand.name,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, WhatsApp",
    description: brand.description,
    publisher: { "@id": orgId(siteUrl) },
    offers: {
      "@type": "Offer",
      name: pilotOffer.name,
      price: pilotOffer.price,
      priceCurrency: pilotOffer.priceCurrency,
      description: pilotOffer.description,
    },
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
}): GraphNode {
  return {
    "@type": "WebPage",
    "@id": `${absolute(input.siteUrl, `/${input.locale}${input.path}`)}#webpage`,
    url: absolute(input.siteUrl, `/${input.locale}${input.path}`),
    name: input.name,
    description: input.description,
    inLanguage: input.locale,
    isPartOf: { "@id": `${input.siteUrl}/#website` },
    ...(input.dateModified ? { dateModified: input.dateModified } : {}),
  };
}

export function jsonLd(graph: GraphNode[]): string {
  // Escape "<" so the inline script cannot close early. The site CSP allows
  // 'unsafe-inline' and is not changed for this script.
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}

export function homeGraph(siteUrl: string): GraphNode[] {
  return [organizationNode(siteUrl), websiteNode(siteUrl), softwareNode(siteUrl)];
}

export function indexable(published: boolean): boolean {
  return site.allowIndexing && published;
}
