import type { MetadataRoute } from "next";
import { allDocuments, hubCopy, pathFor } from "@/content/seo";
import { site, type Locale } from "@/lib/config";
import { alternateLanguages } from "@/lib/seo";

const LOCALES: Locale[] = ["en", "ar"];

function entry(path: string, locales: Locale[], lastModified?: string): MetadataRoute.Sitemap {
  const languages = Object.fromEntries(
    Object.entries(alternateLanguages(path, locales)).map(([code, href]) => [code, `${site.siteUrl}${href}`]),
  );
  return locales.map((locale) => ({
    url: `${site.siteUrl}/${locale}${path}`,
    lastModified: lastModified ? new Date(lastModified) : undefined,
    alternates: { languages },
  }));
}

export default function sitemap(): MetadataRoute.Sitemap {
  const pages: MetadataRoute.Sitemap = [
    ...entry("", LOCALES),
    ...entry("/privacy", LOCALES),
    ...entry("/terms", LOCALES),
  ];
  for (const kind of ["faq", "compare"] as const) {
    const locales = LOCALES.filter((locale) => hubCopy(kind, locale).status === "published");
    if (locales.length) pages.push(...entry(kind === "faq" ? "/faq" : "/compare", locales));
  }
  for (const doc of allDocuments()) {
    const locales = LOCALES.filter((locale) => doc[locale].status === "published");
    if (!locales.length) continue;
    pages.push(...entry(pathFor(doc), locales, doc.lastChecked));
  }
  return pages;
}
