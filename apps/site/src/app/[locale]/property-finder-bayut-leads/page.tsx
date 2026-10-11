import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Article, FaqBlock } from "@/components/Article";
import { isLocale, site } from "@/lib/config";
import { slot } from "@/lib/deck";
import { splitPortalRoutes } from "@/lib/portal-routes";
import { faqNode, pageMetadata, webPageNode } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({
    locale,
    path: "/property-finder-bayut-leads",
    title: slot(locale, "pfb.seo.title"),
    description: slot(locale, "pfb.seo.meta"),
    index: site.allowIndexing,
  });
}

export default async function PortalPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const faqs = [1, 2, 3, 4, 5].map((n) => ({ q: slot(locale, `pfb.faq.q${n}`), a: slot(locale, `pfb.faq.a${n}`) }));
  const routes = splitPortalRoutes(slot(locale, "pfb.route.body"));
  return (
    <Article
      locale={locale}
      path="/property-finder-bayut-leads"
      h1={slot(locale, "pfb.h1")}
      lede={slot(locale, "pfb.sub")}
      graph={[
        webPageNode({ siteUrl: site.canonicalOrigin, locale, path: "/property-finder-bayut-leads", name: slot(locale, "pfb.seo.h1"), description: slot(locale, "pfb.seo.meta") }),
        faqNode({ siteUrl: site.canonicalOrigin, locale, path: "/property-finder-bayut-leads", questions: faqs.map((item) => ({ name: item.q, text: item.a })) }),
      ]}
      closeH={slot(locale, "pfb.close.h2")}
      closeBody={slot(locale, "pfb.close.body")}
      closeCta={slot(locale, "pfb.close.cta")}
    >
      <section className="section" id="routes">
        <div className="wrap">
          <h2>{slot(locale, "pfb.route.h2")}</h2>
          <div className="split">
            <article className="panel"><p>{routes.email}</p><p className="fine">{slot(locale, "pfb.route.dubizzle")}</p></article>
            {routes.chat ? <article className="panel"><p>{routes.chat}</p></article> : null}
          </div>
          <h2>{slot(locale, "pfb.no.h2")}</h2>
          <p className="lede">{slot(locale, "pfb.no.body")}</p>
          <h2>{slot(locale, "pfb.flow.h2")}</h2>
          <ol className="stages">
            {[1, 2, 3, 4].map((n) => (
              <li key={n} id={n === 3 ? "sla" : undefined}>{slot(locale, `pfb.flow.${n}`)}</li>
            ))}
          </ol>
          <p className="fine">{slot(locale, "pfb.proof")}</p>
          <h2>{slot(locale, "pfb.badge.h2")}</h2>
          <p>{slot(locale, "pfb.badge.pf")}</p>
          <p>{slot(locale, "pfb.badge.bayut")}</p>
          <p className="fine">{slot(locale, "pfb.badge.note")}</p>
          <p className="fine">{slot(locale, "pfb.badge.src")}</p>
          <h2>{slot(locale, "pfb.faq.h2")}</h2>
          <FaqBlock items={faqs} />
        </div>
      </section>
    </Article>
  );
}
