import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeckArticle } from "@/components/DeckArticle";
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

export default async function PortalLeadsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const faqs = [1, 2, 3, 4, 5].map((n) => ({ q: slot(locale, `pfb.faq.q${n}`), a: slot(locale, `pfb.faq.a${n}`) }));
  const routes = splitPortalRoutes(slot(locale, "pfb.route.body"));
  return (
    <DeckArticle
      locale={locale}
      path="/property-finder-bayut-leads"
      h1={slot(locale, "pfb.h1")}
      lede={slot(locale, "pfb.sub")}
      cta={slot(locale, "pfb.cta")}
      graph={[
        webPageNode({
          siteUrl: site.siteUrl,
          locale,
          path: "/property-finder-bayut-leads",
          name: slot(locale, "pfb.seo.h1"),
          description: slot(locale, "pfb.seo.meta"),
        }),
        faqNode({
          siteUrl: site.siteUrl,
          locale,
          path: "/property-finder-bayut-leads",
          questions: faqs.map((item) => ({ name: item.q, text: item.a })),
        }),
      ]}
      closeH={slot(locale, "pfb.close.h2")}
      closeBody={slot(locale, "pfb.close.body")}
      closeCta={slot(locale, "pfb.close.cta")}
    >
      <section className="sec" id="routes">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "pfb.route.h2")}</h2>
          <div className="route-grid">
            <article>
              <p>{routes.email}</p>
              <p className="fine">{slot(locale, "pfb.route.dubizzle")}</p>
            </article>
            {routes.chat ? (
              <article>
                <p>{routes.chat}</p>
              </article>
            ) : null}
          </div>
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "pfb.no.h2")}</h2>
          <p className="lede">{slot(locale, "pfb.no.body")}</p>
        </div>
      </section>
      <section className="sec" id="flow">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "pfb.flow.h2")}</h2>
          <ol className="timeline flow">
            {[1, 2, 3, 4].map((n) => (
              <li key={n} id={n === 3 ? "sla" : undefined}>
                {slot(locale, `pfb.flow.${n}`)}
              </li>
            ))}
          </ol>
          <p className="fine">{slot(locale, "pfb.proof")}</p>
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "pfb.badge.h2")}</h2>
          <p className="lede">{slot(locale, "pfb.badge.pf")}</p>
          <p className="lede">{slot(locale, "pfb.badge.bayut")}</p>
          <p className="fine">{slot(locale, "pfb.badge.note")}</p>
          <p className="fine">{slot(locale, "pfb.badge.src")}</p>
        </div>
      </section>
      <section className="sec" id="faq">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "pfb.faq.h2")}</h2>
          <div className="faq">
            {faqs.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </DeckArticle>
  );
}
