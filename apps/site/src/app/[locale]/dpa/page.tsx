import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LegalPage } from "@/components/content/LegalPage";
import { isLocale } from "@/lib/config";
import { legalMetadata } from "@/lib/legal-meta";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return legalMetadata("dpa", params);
}

export default async function Dpa({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <LegalPage kind="dpa" locale={locale} />;
}
