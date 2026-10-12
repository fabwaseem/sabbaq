import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SecurityArticle } from "@/components/content/SecurityArticle";
import { isLocale, site } from "@/lib/config";
import { slot } from "@/lib/deck";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({
    locale,
    path: "/security",
    title: slot(locale, "sec.seo.title"),
    description: slot(locale, "sec.seo.meta"),
    index: site.allowIndexing,
  });
}

export default async function SecurityPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <SecurityArticle locale={locale} />;
}
