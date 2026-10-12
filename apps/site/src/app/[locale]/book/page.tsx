import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookArticle } from "@/components/content/BookArticle";
import { isLocale, site } from "@/lib/config";
import { slot } from "@/lib/deck";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({
    locale,
    path: "/book",
    title: slot(locale, "book.seo.title"),
    description: slot(locale, "book.seo.meta"),
    index: site.allowIndexing,
  });
}

export default async function BookPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <BookArticle locale={locale} />;
}
