import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppLink } from "@/components/AppLink";
import { DeckArticle } from "@/components/DeckArticle";
import { Container, Grid, Section, SectionHeader } from "@/components/ui/primitives";
import { EmailText } from "@/components/EmailText";
import { isLocale, site } from "@/lib/config";
import { slot, slotList } from "@/lib/deck";
import { pageMetadata, webPageNode } from "@/lib/seo";

const STEPS = [1, 2, 3] as const;
const EXAMPLE = [1, 2, 3, 4, 5, 6] as const;
const COVERS = [1, 2, 3, 4, 5] as const;
const EXCLUSIONS = [1, 2, 3, 4, 5, 6, 7] as const;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({
    locale,
    path: "/guarantee",
    title: slot(locale, "guar.seo.title"),
    description: slot(locale, "guar.seo.meta"),
    index: site.allowIndexing,
  });
}

export default async function GuaranteePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const refundHref = `/${locale}/refund`;
  return (
    <DeckArticle
      locale={locale}
      path="/guarantee"
      h1={slot(locale, "guar.h1")}
      lede={slot(locale, "guar.sub")}
      eyebrow={slot(locale, "guar.eyebrow")}
      cta={slot(locale, "guar.cta")}
      graph={[
        webPageNode({
          siteUrl: site.siteUrl,
          locale,
          path: "/guarantee",
          name: slot(locale, "guar.seo.h1"),
          description: slot(locale, "guar.seo.meta"),
        }),
      ]}
      closeH={slot(locale, "guar.close.h2")}
      closeBody={slot(locale, "guar.close.body")}
      closeCta={slot(locale, "guar.close.cta")}
    >
      <Section id="measure" labelledBy="measure-heading">
        <Container>
          <SectionHeader id="measure-heading" title={slot(locale, "guar.m.h2")} />
          <figure className="guarantee" aria-labelledby="measure-heading">
            <bdi className="sla-badge tnum">{slot(locale, "guar.badge")}</bdi>
            <ol className="measure-steps">
              {STEPS.map((n) => (
                <li key={n}>
                  <span className="n tnum">{String(n).padStart(2, "0")}</span>
                  <p>{slot(locale, `guar.m.${n}`)}</p>
                </li>
              ))}
            </ol>
            <figcaption className="measure-email">{slot(locale, "guar.m.email")}</figcaption>
          </figure>
          <p className="lede">{slot(locale, "guar.m.note")}</p>
          <p className="fine">{slot(locale, "guar.m.report")}</p>
        </Container>
      </Section>
      <Section id="example">
        <Container>
          <SectionHeader title={slot(locale, "guar.ex.h2")} kicker={slot(locale, "guar.ex.chip")} />
          <div className="worked card-dark">
            <p className="worked-stat tnum">{slot(locale, "guar.badge")}</p>
            <ol className="worked-lines">
              {EXAMPLE.map((n) => (
                <li key={n}>{slot(locale, `guar.ex.${n}`)}</li>
              ))}
            </ol>
          </div>
        </Container>
      </Section>
      <Section id="claim">
        <Container>
          <SectionHeader title={slot(locale, "guar.c.h2")} />
          <Grid className="trust-grid" cols={2}>
            <article className="trust">
              <ol className="claim-steps">
                {COVERS.map((n) => (
                  <li key={n}>
                    <EmailText text={slot(locale, `guar.c.y${n}`)} />
                  </li>
                ))}
              </ol>
            </article>
            <article className="trust never">
              <ul className="exclusions">
                {EXCLUSIONS.map((n) => (
                  <li key={n}>{slot(locale, `guar.c.n${n}`)}</li>
                ))}
              </ul>
            </article>
          </Grid>
          <p className="fine">{slot(locale, "guar.c.foot")}</p>
          <p className="fine">
            <AppLink href={refundHref}>{slot(locale, "guar.c.link")}</AppLink>
          </p>
        </Container>
      </Section>
      <Section id="report">
        <Container>
          <SectionHeader title={slot(locale, "guar.r.h2")} kicker={slot(locale, "guar.r.chip")} />
          <ul className="chips">
            {slotList(locale, "guar.r.fields").map((field) => (
              <li key={field}>{field}</li>
            ))}
          </ul>
          <p className="fine">
            <AppLink href={refundHref}>{slot(locale, "guar.close.terms")}</AppLink>
          </p>
        </Container>
      </Section>
    </DeckArticle>
  );
}
