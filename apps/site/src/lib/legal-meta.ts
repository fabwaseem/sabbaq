import type { Metadata } from "next";
import { legalDoc, type LegalKind } from "@/content/legal";
import { isLocale } from "@/lib/config";
import { pageMetadata } from "@/lib/seo";

/** Published legal pages are indexable, with a canonical URL and EN/AR alternates. */
export async function legalMetadata(kind: LegalKind, params: Promise<{ locale: string }>): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const doc = legalDoc(kind, locale);
  return pageMetadata({
    locale,
    path: `/${kind}`,
    title: doc.title,
    description: doc.description,
    index: true,
  });
}
