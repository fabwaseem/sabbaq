import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppLink } from "@/components/AppLink";
import { Article } from "@/components/Article";
import { EmailText } from "@/components/EmailText";
import { isLocale, site } from "@/lib/config";
import { slot, slotList } from "@/lib/deck";
import { pageMetadata, webPageNode } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({ locale, path: "/guarantee", title: slot(locale, "guar.seo.title"), description: slot(locale, "guar.seo.meta"), index: site.allowIndexing });
}

export default async function GuaranteePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <Article
      locale={locale}
      path="/guarantee"
      eyebrow={slot(locale, "guar.eyebrow")}
      h1={slot(locale, "guar.h1")}
      lede={slot(locale, "guar.sub")}
      graph={[webPageNode({ siteUrl: site.canonicalOrigin, locale, path: "/guarantee", name: slot(locale, "guar.seo.h1"), description: slot(locale, "guar.seo.meta") })]}
      closeH={slot(locale, "guar.close.h2")}
      closeBody={slot(locale, "guar.close.body")}
      closeCta={slot(locale, "guar.close.cta")}
    >
      <section className="section" id="measure">
        <div className="wrap">
          <h2>{slot(locale, "guar.m.h2")}</h2>
          <p className="stat ltr">{slot(locale, "guar.badge")}</p>
          <ol className="stages">
            {[1, 2, 3].map((n) => (
              <li key={n}>{slot(locale, `guar.m.${n}`)}</li>
            ))}
          </ol>
          <p>{slot(locale, "guar.m.email")}</p>
          <p className="lede">{slot(locale, "guar.m.note")}</p>
          <p className="fine">{slot(locale, "guar.m.report")}</p>
        </div>
      </section>
      <section className="section" id="example">
        <div className="wrap">
          <h2>{slot(locale, "guar.ex.h2")}</h2>
          <p className="fine">{slot(locale, "guar.ex.chip")}</p>
          <ol className="points">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <li key={n}>{slot(locale, `guar.ex.${n}`)}</li>
            ))}
          </ol>
        </div>
      </section>
      <section className="section" id="claim">
        <div className="wrap split">
          <div>
            <h2>{slot(locale, "guar.c.h2")}</h2>
            <ol className="points">
              {[1, 2, 3, 4, 5].map((n) => (
                <li key={n}><EmailText text={slot(locale, `guar.c.y${n}`)} /></li>
              ))}
            </ol>
          </div>
          <ul className="points">
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <li key={n}>{slot(locale, `guar.c.n${n}`)}</li>
            ))}
          </ul>
        </div>
        <div className="wrap">
          <p className="fine">{slot(locale, "guar.c.foot")}</p>
          <p><AppLink href={`/${locale}/refund`}>{slot(locale, "guar.c.link")}</AppLink></p>
        </div>
      </section>
      <section className="section" id="report">
        <div className="wrap">
          <h2>{slot(locale, "guar.r.h2")}</h2>
          <p className="fine">{slot(locale, "guar.r.chip")}</p>
          <ul className="chips">
            {slotList(locale, "guar.r.fields").map((field) => (
              <li key={field}>{field}</li>
            ))}
          </ul>
          <p><AppLink href={`/${locale}/refund`}>{slot(locale, "guar.close.terms")}</AppLink></p>
        </div>
      </section>
    </Article>
  );
}
