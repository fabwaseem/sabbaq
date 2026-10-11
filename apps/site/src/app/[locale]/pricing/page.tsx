import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Article, FaqBlock } from "@/components/Article";
import { PricingBoard } from "@/components/PricingBoard";
import { isLocale, site } from "@/lib/config";
import { pricingFaqs, slot } from "@/lib/deck";
import { loadFounding } from "@/lib/founding";
import { pageMetadata, pricingGraph } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({ locale, path: "/pricing", title: slot(locale, "pricing.seo.title"), description: slot(locale, "pricing.seo.meta"), index: site.allowIndexing });
}

export default async function PricingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const founding = await loadFounding();
  return (
    <Article
      locale={locale}
      path="/pricing"
      h1={slot(locale, "pricing.d1.h1")}
      lede={slot(locale, "pricing.d1.sub")}
      graph={pricingGraph(site.canonicalOrigin, locale)}
      closeH={slot(locale, "pricing.d1.close.h")}
      closeBody={slot(locale, "pricing.d1.close.body")}
      closeCta={slot(locale, "pricing.d1.card.cta")}
    >
      <section className="section">
        <div className="wrap">
          <p className="fine">{slot(locale, "pricing.d1.vat")}</p>
          <PricingBoard locale={locale} foundingOpen={founding.open} />
          <p className="fine">{slot(locale, "pricing.d1.annual.note")}</p>
          <p className="fine">{slot(locale, "pricing.d1.x.setup")}</p>
          <p className="fine">{slot(locale, "pricing.d1.x.over")}</p>
          <h2>{slot(locale, "pricing.d1.faq.h")}</h2>
          <FaqBlock items={pricingFaqs(locale)} />
        </div>
      </section>
    </Article>
  );
}
