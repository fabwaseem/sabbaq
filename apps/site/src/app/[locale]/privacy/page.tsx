import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LegalView } from "@/components/LegalView";
import { isLocale } from "@/lib/config";
import { legalMetadata } from "@/lib/legal-meta";

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return legalMetadata("privacy", params);
}

export default async function Privacy({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <LegalView locale={locale} kind="privacy" />;
}
