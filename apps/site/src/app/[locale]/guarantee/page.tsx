import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppLink } from "@/components/AppLink";
import { DeckArticle } from "@/components/DeckArticle";
import { EmailText } from "@/components/EmailText";
import { isLocale, site } from "@/lib/config";
import { slot } from "@/lib/deck";
import { pageMetadata, webPageNode } from "@/lib/seo";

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
  return (
    <DeckArticle
      locale={locale}
      path="/guarantee"
      h1={slot(locale, "guar.h1")}
      lede={slot(locale, "guar.sub")}
      eyebrow={slot(locale, "guar.eyebrow")}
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
      <section className="sec">
        <div className="wrap">
          <p className="tnum sla-badge" style={{ display: "inline-flex" }}>{slot(locale, "guar.badge")}</p>
          <h2 className="h2">{slot(locale, "guar.m.h2")}</h2>
          <ol className="timeline">
            {[1, 2, 3].map((n) => (
              <li key={n}>{slot(locale, `guar.m.${n}`)}</li>
            ))}
          </ol>
          <p className="lede">{slot(locale, "guar.m.email")}</p>
          <p className="fine">{slot(locale, "guar.m.note")}</p>
          <p className="fine">{slot(locale, "guar.m.report")}</p>
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "guar.ex.h2")}</h2>
          <p className="fine">{slot(locale, "guar.ex.chip")}</p>
          <ol className="points">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <li key={n}>{slot(locale, `guar.ex.${n}`)}</li>
            ))}
          </ol>
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "guar.ex.h2")}</h2>
          <p className="fine">{slot(locale, "guar.ex.chip")}</p>
          <ol className="points">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <li key={n}>{slot(locale, `guar.ex.${n}`)}</li>
            ))}
          </ol>
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "guar.c.h2")}</h2>
          <div className="trust-grid">
            <article className="trust">
              <ul>
                {[1, 2, 3, 4, 5].map((n) => (
                  <li key={n}>
                    <EmailText text={slot(locale, `guar.c.y${n}`)} />
                  </li>
                ))}
              </ul>
            </article>
            <article className="trust never">
              <ul>
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <li key={n}>{slot(locale, `guar.c.n${n}`)}</li>
                ))}
              </ul>
            </article>
          </div>
          <p className="fine">{slot(locale, "guar.c.foot")}</p>
          <p className="fine">
            <AppLink href={`/${locale}/refund#guarantee`}>{slot(locale, "guar.c.link")}</AppLink>
          </p>
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "guar.r.h2")}</h2>
          <p className="fine">{slot(locale, "guar.r.chip")}</p>
          <p className="lede">{slot(locale, "guar.r.fields")}</p>
          <p className="fine">
            <AppLink href={`/${locale}/refund#guarantee`}>{slot(locale, "guar.close.terms")}</AppLink>
          </p>
        </div>
      </section>
    </DeckArticle>
  );
}
