import type { Metadata } from "next";
import { legalDoc, legalMode, type LegalKind } from "@/content/legal";
import { getCopy } from "@/lib/copy";
import { isLocale, site } from "@/lib/config";
import { pageMetadata } from "@/lib/seo";
import { text, type Dict } from "@/lib/types";

/** Stubs and drafts stay out of the index. Published legal pages are indexed like any other page. */
export async function legalMetadata(kind: LegalKind, params: Promise<{ locale: string }>): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const ui = getCopy(locale).ui as Dict;
  const doc = legalDoc(kind, locale);
  const mode = legalMode(doc, site);
  return pageMetadata({
    locale,
    path: `/${kind}`,
    title: mode === "stub" ? text(ui.legal_h) : doc.title,
    description: mode === "stub" ? text(ui.legal_p) : doc.sections[0]?.p[0] ?? doc.title,
    index: mode === "published",
  });
}
