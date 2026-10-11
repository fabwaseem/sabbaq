import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Article, FaqBlock, SlotList } from "@/components/Article";
import { isLocale, site, type Locale } from "@/lib/config";
import { slot } from "@/lib/deck";
import { faqNode, pageMetadata, webPageNode } from "@/lib/seo";
import { siteNumbers } from "../../../../../../content/site/site-numbers";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({ locale, path: "/how-it-works", title: slot(locale, "hiw.seo.title"), description: slot(locale, "hiw.seo.meta"), index: site.allowIndexing });
}

export default async function HowItWorksPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const steps = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ n, name: slot(locale, `hiw.setup.s${n}.t`), text: slot(locale, `hiw.setup.s${n}.b`), optional: n === 3 || n === 4 }));
  const faqs = [1, 2, 3, 4].map((n) => ({ q: slot(locale, `hiw.faq.q${n}`), a: slot(locale, `hiw.faq.a${n}`) }));
  return (
    <Article
      locale={locale}
      path="/how-it-works"
      h1={slot(locale, "hiw.h1")}
      lede={slot(locale, "hiw.sub")}
      graph={[
        webPageNode({ siteUrl: site.canonicalOrigin, locale, path: "/how-it-works", name: slot(locale, "hiw.seo.h1"), description: slot(locale, "hiw.seo.meta") }),
        faqNode({ siteUrl: site.canonicalOrigin, locale, path: "/how-it-works", questions: faqs.map((item) => ({ name: item.q, text: item.a })) }),
      ]}
      closeH={slot(locale, "hiw.close.h2")}
      closeBody={slot(locale, "hiw.close.body")}
      closeCta={slot(locale, "hiw.close.cta")}
    >
      <Flow locale={locale} />
      <section className="section" id="setup">
        <div className="wrap">
          <h2>{slot(locale, "hiw.setup.h2")}</h2>
          <p className="lede">{slot(locale, "hiw.setup.intro")}</p>
          <ol className="stages">
            {steps.map((step) => (
              <li key={step.n}>
                <bdi className="ltr n">{step.n}</bdi>
                <h3>{step.name}{step.optional ? (locale === "ar" ? " (اختياري)" : " (optional)") : ""}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="section" id="sla">
        <div className="wrap split">
          <p className="stat ltr">{siteNumbers.sla}</p>
          <div>
            <h2>{slot(locale, "hiw.sla.h2")}</h2>
            <p className="lede">{slot(locale, "hiw.sla.body")}</p>
          </div>
        </div>
      </section>
      <section className="section" id="number">
        <div className="wrap">
          <h2>{slot(locale, "hiw.need.h2")}</h2>
          <SlotList items={[1, 2, 3, 4, 5, 6].map((n) => slot(locale, `hiw.need.${n}`))} />
          <h2>{slot(locale, "hiw.live.h2")}</h2>
          <p>{slot(locale, "hiw.live.body")}</p>
        </div>
      </section>
      <section className="section" id="demo">
        <div className="wrap">
          <h2>{slot(locale, "hiw.video.h2")}</h2>
          <p className="fine">{slot(locale, "hiw.video.chip")}</p>
          {site.videoId ? (
            <div className="video">
              <iframe
                title={slot(locale, "hiw.video.h2")}
                src={`https://www.youtube-nocookie.com/embed/${site.videoId}`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : null}
          <p className="sr-only">{slot(locale, "hiw.video.transcript")}</p>
          <h2>{slot(locale, "hiw.faq.h2")}</h2>
          <FaqBlock items={faqs} />
        </div>
      </section>
    </Article>
  );
}

function Flow({ locale }: { locale: Locale }) {
  return (
    <section className="section" id="flow">
      <div className="wrap">
        <h2>{slot(locale, "hiw.flow.h2")}</h2>
        <p className="fine">{slot(locale, "hiw.flow.mock")}</p>
        <ol className="stages">
          {[1, 2, 3, 4, 5].map((n) => (
            <li key={n} id={n === 4 ? "routing" : undefined}>
              <bdi className="ltr n">{String(n).padStart(2, "0")}</bdi>
              <h3>{slot(locale, `hiw.flow.s${n}.t`)}</h3>
              <p>{slot(locale, `hiw.flow.s${n}.b`)}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
