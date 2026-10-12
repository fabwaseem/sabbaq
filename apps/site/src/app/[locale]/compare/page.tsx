import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HubPage } from "@/components/content/HubPage";
import { hubCopy, isViewable, publishedLocales } from "@/content/seo";
import { isLocale } from "@/lib/config";
import { indexable, pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const hub = hubCopy("compare", locale);
  if (!isViewable(hub.status)) return { title: "Page not found.", robots: { index: false, follow: false } };
  return pageMetadata({
    locale,
    path: "/compare",
    title: hub.title,
    description: hub.description,
    index: indexable(hub.status === "published"),
    locales: publishedLocales({ en: hubCopy("compare", "en"), ar: hubCopy("compare", "ar") }),
  });
}

export default async function CompareHub({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!isViewable(hubCopy("compare", locale).status)) notFound();
  return <HubPage locale={locale} kind="compare" />;
}
