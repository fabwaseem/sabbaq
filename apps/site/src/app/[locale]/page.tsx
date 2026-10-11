import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Home } from "@/components/Home";
import { loadFounding } from "@/lib/founding";
import { getCopy } from "@/lib/copy";
import { isLocale, site } from "@/lib/config";
import { pageMetadata } from "@/lib/seo";
import { text } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const copy = getCopy(locale);
  return pageMetadata({
    locale,
    path: "",
    title: text(copy.title),
    description: text(copy.desc),
    index: site.allowIndexing,
  });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const founding = await loadFounding();
  return <Home locale={locale} founding={founding} />;
}
