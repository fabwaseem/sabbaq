import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocPage } from "@/components/content/DocPage";
import { bySlug, comparisons, isViewable, publishedLocales } from "@/content/seo";
import { isLocale } from "@/lib/config";
import { indexable, pageMetadata } from "@/lib/seo";

export function generateStaticParams() {
  return comparisons().map((doc) => ({ slug: doc.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const doc = bySlug(slug);
  if (!doc || doc.kind !== "compare" || !isViewable(doc[locale].status)) {
    return { title: "Page not found.", robots: { index: false, follow: false } };
  }
  return pageMetadata({
    locale,
    path: `/compare/${doc.slug}`,
    title: doc[locale].title,
    description: doc[locale].description,
    index: indexable(doc[locale].status === "published"),
    locales: publishedLocales(doc),
  });
}

export default async function ComparePage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const doc = bySlug(slug);
  if (!doc || doc.kind !== "compare" || !isViewable(doc[locale].status)) notFound();
  return <DocPage locale={locale} doc={doc} />;
}
