import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeckArticle } from "@/components/DeckArticle";
import { FaqList } from "@/components/FaqList";
import { Check } from "@/components/Icons";
import { Container, Grid, Section, SectionHeader } from "@/components/ui/primitives";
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
      <Section id="routes">
        <Container>
          <SectionHeader title={slot(locale, "pfb.route.h2")} />
          <div className="route-grid" data-cols="2">
            <article>
              <Check />
              <p>{routes.email}</p>
              <p className="fine">{slot(locale, "pfb.route.dubizzle")}</p>
            </article>
            {routes.chat ? (
              <article>
                <Check />
                <p>{routes.chat}</p>
              </article>
            ) : null}
          </div>
        </Container>
      </Section>
      <Section labelledBy="pfb-no-h">
        <Container>
          <article className="card icon-card">
            <Check />
            <h2 className="h2" id="pfb-no-h">{slot(locale, "pfb.no.h2")}</h2>
            <p>{slot(locale, "pfb.no.body")}</p>
          </article>
        </Container>
      </Section>
      <Section id="flow">
        <Container>
          <SectionHeader title={slot(locale, "pfb.flow.h2")} />
          <ol className="timeline flow">
            {[1, 2, 3, 4].map((n) => (
              <li key={n} id={n === 3 ? "sla" : undefined}>
                {slot(locale, `pfb.flow.${n}`)}
              </li>
            ))}
          </ol>
          <p className="fine">{slot(locale, "pfb.proof")}</p>
        </Container>
      </Section>
      <Section>
        <Container>
          <SectionHeader title={slot(locale, "pfb.badge.h2")} />
          <Grid cols={2}>
            {(["pfb.badge.pf", "pfb.badge.bayut"] as const).map((id) => {
              const text = slot(locale, id);
              const colon = text.indexOf(":");
              const title = colon > 0 ? text.slice(0, colon).trim() : text;
              const body = colon > 0 ? text.slice(colon + 1).trim() : text;
              return (
                <article className="card badge-card icon-card" key={id}>
                  <Check />
                  <h3>{title}</h3>
                  <p>{body}</p>
                </article>
              );
            })}
          </Grid>
          <p className="fine">{slot(locale, "pfb.badge.note")}</p>
          <p className="fine">{slot(locale, "pfb.badge.src")}</p>
        </Container>
      </Section>
      <Section id="faq">
        <Container>
          <SectionHeader title={slot(locale, "pfb.faq.h2")} />
          <FaqList items={faqs} />
        </Container>
      </Section>
    </DeckArticle>
  );
}
