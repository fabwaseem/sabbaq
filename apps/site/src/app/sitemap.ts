import type { MetadataRoute } from "next";
import { LEGAL_KINDS, legalDoc, legalMode } from "@/content/legal";
import { allDocuments, hubCopy, pathFor } from "@/content/seo";
import { site, type Locale } from "@/lib/config";
import { alternateLanguages } from "@/lib/seo";

const LOCALES: Locale[] = ["en", "ar"];
const UPDATED = "2026-10-09";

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

function latestChecked(kind: "faq" | "compare", locales: Locale[]): string {
  const dates = allDocuments()
    .filter((doc) => doc.kind === kind && locales.some((locale) => doc[locale].status === "published"))
    .map((doc) => doc.lastChecked)
    .filter((value): value is string => Boolean(value))
    .sort();
  return dates.at(-1) ?? UPDATED;
}

export default function sitemap(): MetadataRoute.Sitemap {
  const pages: MetadataRoute.Sitemap = [
    ...entry("", LOCALES, UPDATED),
    ...entry("/pricing", LOCALES, UPDATED),
  ];
  for (const kind of LEGAL_KINDS) {
    const locales = LOCALES.filter((locale) => legalMode(legalDoc(kind, locale), site) === "published");
    if (locales.length) pages.push(...entry(`/${kind}`, locales, legalDoc(kind, locales[0]).updated ?? UPDATED));
  }
  for (const kind of ["faq", "compare"] as const) {
    const locales = LOCALES.filter((locale) => hubCopy(kind, locale).status === "published");
    if (locales.length) pages.push(...entry(kind === "faq" ? "/faq" : "/compare", locales, latestChecked(kind, locales)));
  }
  for (const doc of allDocuments()) {
    const locales = LOCALES.filter((locale) => doc[locale].status === "published");
    if (!locales.length) continue;
    pages.push(...entry(pathFor(doc), locales, doc.lastChecked ?? UPDATED));
  }
  return pages;
}
