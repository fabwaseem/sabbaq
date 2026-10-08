import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Shell } from "@/components/Shell";
import { getCopy } from "@/lib/copy";
import { isLocale } from "@/lib/config";
import { pageMetadata } from "@/lib/seo";
import { text, type Dict } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const ui = getCopy(locale).ui as Dict;
  return pageMetadata({
    locale,
    path: "/privacy",
    title: text(ui.legal_h),
    description: text(ui.legal_p),
    index: false,
  });
}

export default async function Privacy({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const copy = getCopy(locale);
  const ui = copy.ui as Dict;
  return (
    <Shell locale={locale} copy={copy} suffix="/privacy" legal>
      <main id="content" className="wrap">
        <h1>{text(ui.legal_h)}</h1>
        <p className="stub">{text(ui.legal_p)}</p>
      </main>
    </Shell>
  );
}
