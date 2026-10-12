import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocPage } from "@/components/content/DocPage";
import { bySlug, faqs, isViewable, publishedLocales } from "@/content/seo";
import { isLocale } from "@/lib/config";
import { indexable, pageMetadata } from "@/lib/seo";

export function generateStaticParams() {
  return faqs().map((doc) => ({ slug: doc.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const doc = bySlug(slug);
  if (!doc || doc.kind !== "faq" || !isViewable(doc[locale].status)) {
    return { title: "Page not found.", robots: { index: false, follow: false } };
  }
  return pageMetadata({
    locale,
    path: `/faq/${doc.slug}`,
    title: doc[locale].title,
    description: doc[locale].description,
    index: indexable(doc[locale].status === "published"),
    locales: publishedLocales(doc),
  });
}

export default async function FaqPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const doc = bySlug(slug);
  if (!doc || doc.kind !== "faq" || !isViewable(doc[locale].status)) notFound();
  return <DocPage locale={locale} doc={doc} />;
}
