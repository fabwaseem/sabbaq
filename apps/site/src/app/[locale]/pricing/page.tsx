import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pricing } from "@/components/Pricing";
import { loadFounding } from "@/lib/founding";
import { isLocale, site } from "@/lib/config";
import { pricingCopy } from "@/lib/plans";
import { pageMetadata } from "@/lib/seo";
import { plain } from "@/components/Rich";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const copy = pricingCopy(locale);
  return pageMetadata({
    locale,
    path: "/pricing",
    title: copy.title,
    description: plain(copy.description),
    index: site.allowIndexing,
  });
}

export default async function PricingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const founding = await loadFounding();
  return <Pricing locale={locale} founding={founding} />;
}
