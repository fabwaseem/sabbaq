import { plain } from "@/components/content/Rich";
import type { Locale } from "@/lib/config";
import { site } from "@/lib/config";
import { applySiteNumbers } from "@/lib/site-numbers";
import { arabicFaqPage } from "@/lib/arabic-faq";
import { documents } from "./catalog";
import hubsJson from "./hubs.json";
import type { HubCopy, HubFile, PageStatus, SeoDocument, SeoKind } from "./types";

const hubs = hubsJson as HubFile;

export function allDocuments(): SeoDocument[] {
  return documents;
}

export function presentDocument(doc: SeoDocument): SeoDocument {
  const ar = doc.kind === "faq" ? arabicFaqPage(doc.slug, doc.ar.sources) : null;
  return ar ? { ...doc, ar } : doc;
}

export function faqs(): SeoDocument[] {
  return documents.filter((doc) => doc.kind === "faq").map(presentDocument);
}

export function comparisons(): SeoDocument[] {
  return documents.filter((doc) => doc.kind === "compare");
}

export function bySlug(slug: string): SeoDocument | undefined {
  const doc = documents.find((item) => item.slug === slug);
  return doc ? presentDocument(doc) : undefined;
}

export function isViewable(status: PageStatus): boolean {
  return status === "published" || site.contentPreview;
}

export function hubCopy(kind: SeoKind, locale: Locale): HubCopy {
  return kind === "faq" ? hubs.faq[locale] : hubs.compare[locale];
}

export function hubGroups(): HubFile["faq"]["groups"] {
  return hubs.faq.groups;
}

export function publishedIn(kind: SeoKind, locale: Locale): SeoDocument[] {
  return documents.map(presentDocument).filter((doc) => doc.kind === kind && doc[locale].status === "published");
}

export function publishedLocales(page: { en: { status: PageStatus }; ar: { status: PageStatus } }): Locale[] {
  return (["en", "ar"] as const).filter((locale) => page[locale].status === "published");
}

export function pathFor(doc: SeoDocument): string {
  return `/${doc.kind === "faq" ? "faq" : "compare"}/${doc.slug}`;
}

export function relatedFaqs(doc: SeoDocument, locale: Locale): SeoDocument[] {
  const pool = faqs();
  const picked = doc.related
    .map((slug) => pool.find((item) => item.slug === slug))
    .filter((item): item is SeoDocument => Boolean(item && isViewable(item[locale].status)));
  if (picked.length >= 3) return picked.slice(0, 3);
  const extra = pool.filter((item) => item.slug !== doc.slug && isViewable(item[locale].status) && !picked.includes(item));
  return [...picked, ...extra].slice(0, 3);
}

export function linkedComparison(doc: SeoDocument, locale: Locale): SeoDocument | undefined {
  if (!doc.compare) return undefined;
  const match = bySlug(doc.compare);
  if (!match || match.kind !== "compare" || !isViewable(match[locale].status)) return undefined;
  return match;
}

export function answerText(doc: SeoDocument, locale: Locale): string {
  return plain(applySiteNumbers(doc[locale].answer));
}

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

export function lastCheckedLine(locale: Locale, iso: string): string {
  const [year, month, day] = iso.split("-");
  const index = Number(month) - 1;
  if (locale === "ar") {
    return `آخر تحقق: <bdi dir="ltr">${Number(day)}</bdi> ${MONTHS_AR[index]} <bdi dir="ltr">${year}</bdi>`;
  }
  return `Last checked: ${Number(day)} ${MONTHS_EN[index]} ${year}`;
}

function sectionParts(sections: { h2: string; paragraphs: string[]; items?: string[] }[] | undefined): string[] {
  const parts: string[] = [];
  for (const section of sections ?? []) parts.push(section.h2, ...section.paragraphs, ...(section.items ?? []));
  return parts;
}

export function renderedBlob(doc: SeoDocument, locale: Locale): string {
  const copy = doc[locale];
  const parts = [
    copy.title,
    copy.description,
    copy.h1,
    copy.answer,
    copy.crumb,
    copy.cardTitle,
    copy.card,
    copy.checkedNote,
    copy.faqHeading,
    copy.linksHeading,
    copy.sourcesHeading,
    copy.sourcesIntro,
    copy.disclaimer,
  ];
  parts.push(...sectionParts(copy.beforeTable), ...sectionParts(copy.sections));
  for (const source of copy.sources) parts.push(source.label);
  if (copy.table) {
    parts.push(copy.table.caption, copy.table.note, ...copy.table.columns);
    for (const row of copy.table.rows) parts.push(row.label, ...row.cells);
  }
  if (copy.fair) parts.push(copy.fair.h2, ...copy.fair.paragraphs, ...(copy.fair.items ?? []));
  for (const faq of copy.faqs ?? []) parts.push(faq.q, faq.a);
  for (const link of copy.links ?? []) parts.push(link.label);
  if (copy.cta) parts.push(copy.cta.h2, ...copy.cta.paragraphs, ...copy.cta.links.map((link) => link.label));
  return parts.filter((part): part is string => Boolean(part)).join("\n");
}
