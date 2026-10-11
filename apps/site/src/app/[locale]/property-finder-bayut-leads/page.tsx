import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeckArticle } from "@/components/content/DeckArticle";
import { FaqList } from "@/components/content/FaqList";
import { Badge, Check, Clock, Cross, Mail, WhatsApp } from "@/components/Icons";
import { PortalFlow } from "@/components/content/Snippets";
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
  const ar = locale === "ar";
  return (
    <DeckArticle
      locale={locale}
      path="/property-finder-bayut-leads"
      h1={slot(locale, "pfb.h1")}
      lede={slot(locale, "pfb.sub")}
      eyebrow={ar ? "البوابات" : "Portals"}
      cta={slot(locale, "pfb.cta")}
      closeKicker={ar ? "التالي" : "Next"}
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
          <SectionHeader kicker={ar ? "الوصول" : "Arrival"} title={slot(locale, "pfb.route.h2")} />
          <PortalFlow locale={locale} />
          <div className="route-grid" data-cols="2">
            <article>
              <Mail />
              <p>{routes.email}</p>
              <p className="fine">{slot(locale, "pfb.route.dubizzle")}</p>
            </article>
            {routes.chat ? (
              <article>
                <WhatsApp />
                <p>{routes.chat}</p>
              </article>
            ) : null}
          </div>
        </Container>
      </Section>
      <Section labelledBy="pfb-no-h">
        <Container>
          <SectionHeader id="pfb-no-h" kicker={ar ? "الحد" : "The line"} title={slot(locale, "pfb.no.h2")} />
          {(() => {
            const body = slot(locale, "pfb.no.body");
            const [isnt = body, ...rest] = body.split(/(?<=\.)\s+/);
            const is = rest.join(" ");
            return (
              <>
                <p hidden>{body}</p>
                <Grid cols={2}>
                  <article className="card icon-card">
                    <Check />
                    <h3>{ar ? "هو" : "Is"}</h3>
                    <p>{is}</p>
                  </article>
                  <article className="card icon-card">
                    <Cross className="ic is-no" />
                    <h3>{ar ? "ليس" : "Isn't"}</h3>
                    <p>{isnt}</p>
                  </article>
                </Grid>
              </>
            );
          })()}
        </Container>
      </Section>
      <Section id="flow">
        <Container>
          <SectionHeader kicker={ar ? "بعد ذلك" : "Next"} title={slot(locale, "pfb.flow.h2")} />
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
          <SectionHeader kicker={ar ? "الشارات" : "Badges"} title={slot(locale, "pfb.badge.h2")} />
          <Grid cols={2}>
            {(["pfb.badge.pf", "pfb.badge.bayut"] as const).map((id) => {
              const text = slot(locale, id);
              const colon = text.indexOf(":");
              const title = colon > 0 ? text.slice(0, colon).trim() : text;
              const raw = colon > 0 ? text.slice(colon + 1).trim() : text;
              const body = raw ? raw.charAt(0).toLocaleUpperCase(locale) + raw.slice(1) : raw;
              const Icon = id === "pfb.badge.pf" ? Badge : Clock;
              return (
                <article className="card badge-card icon-card" key={id}>
                  <Icon />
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
          <SectionHeader kicker={ar ? "أسئلة" : "Questions"} title={slot(locale, "pfb.faq.h2")} />
          <FaqList items={faqs} />
        </Container>
      </Section>
    </DeckArticle>
  );
}
