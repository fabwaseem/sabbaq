import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LegalView } from "@/components/LegalView";
import { isLocale } from "@/lib/config";
import { legalMetadata } from "@/lib/legal-meta";

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return legalMetadata("dpa", params);
}

export default async function Dpa({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <LegalView locale={locale} kind="dpa" />;
}
