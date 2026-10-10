import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Home } from "@/components/Home";
import { isLocale, site } from "@/lib/config";
import { slot } from "@/lib/deck";
import { loadFounding } from "@/lib/founding";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({
    locale,
    path: "",
    title: slot(locale, "home.seo.title"),
    description: slot(locale, "home.seo.meta"),
    index: site.allowIndexing,
  });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const founding = await loadFounding();
  return <Home locale={locale} founding={founding} />;
}
