import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeckArticle, SlotList } from "@/components/DeckArticle";
import { LiteYouTube } from "@/components/LiteYouTube";
import { isLocale, site } from "@/lib/config";
import { slot } from "@/lib/deck";
import { faqNode, pageMetadata, webPageNode } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  return pageMetadata({
    locale,
    path: "/how-it-works",
    title: slot(locale, "hiw.seo.title"),
    description: slot(locale, "hiw.seo.meta"),
    index: site.allowIndexing,
  });
}

export default async function HowItWorksPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const steps = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    name: slot(locale, `hiw.setup.s${n}.t`),
    text: slot(locale, `hiw.setup.s${n}.b`),
  }));
  const faqs = [1, 2, 3, 4].map((n) => ({ q: slot(locale, `hiw.faq.q${n}`), a: slot(locale, `hiw.faq.a${n}`) }));
  const graph = [
    webPageNode({
      siteUrl: site.siteUrl,
      locale,
      path: "/how-it-works",
      name: slot(locale, "hiw.seo.h1"),
      description: slot(locale, "hiw.seo.meta"),
    }),
    {
      "@type": "HowTo",
      name: slot(locale, "hiw.setup.h2"),
      step: steps.map((step, index) => ({
        "@type": "HowToStep",
        position: index + 1,
        name: step.name,
        text: step.text,
      })),
    },
    faqNode({ siteUrl: site.siteUrl, locale, path: "/how-it-works", questions: faqs.map((item) => ({ name: item.q, text: item.a })) }),
  ];
  return (
    <DeckArticle
      locale={locale}
      path="/how-it-works"
      h1={slot(locale, "hiw.h1")}
      lede={slot(locale, "hiw.sub")}
      graph={graph}
      closeH={slot(locale, "hiw.close.h2")}
      closeBody={slot(locale, "hiw.close.body")}
      closeCta={slot(locale, "hiw.close.cta")}
    >
      <section className="sec" id="flow">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "hiw.flow.h2")}</h2>
          <p className="fine">{slot(locale, "hiw.flow.mock")}</p>
          <div className="step-grid">
            {[1, 2, 3, 4, 5].map((n) => (
              <article className="card" key={n} id={n === 4 ? "routing" : undefined}>
                <h3>{slot(locale, `hiw.flow.s${n}.t`)}</h3>
                <p>{slot(locale, `hiw.flow.s${n}.b`)}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="sec" id="setup">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "hiw.setup.h2")}</h2>
          <p className="lede">{slot(locale, "hiw.setup.intro")}</p>
          <ol className="timeline">
            {steps.map((step) => (
              <li key={step.name}>
                <b>{step.name}</b>
                <span className="fine">{step.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="sec" id="sla">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "hiw.sla.h2")}</h2>
          <p className="lede">{slot(locale, "hiw.sla.body")}</p>
        </div>
      </section>
      <section className="sec" id="number">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "hiw.need.h2")}</h2>
          <SlotList items={[1, 2, 3, 4, 5, 6].map((n) => slot(locale, `hiw.need.${n}`))} />
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "hiw.live.h2")}</h2>
          <p className="lede">{slot(locale, "hiw.live.body")}</p>
        </div>
      </section>
      <section className="sec" id="demo">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "hiw.video.h2")}</h2>
          <p className="fine">{slot(locale, "hiw.video.chip")}</p>
          {site.videoId ? (
            <LiteYouTube
              videoId={site.videoId}
              locale={locale}
              title={slot(locale, "hiw.video.h2")}
              caption={slot(locale, "hiw.video.chip")}
              capsub={slot(locale, "hiw.video.transcript")}
              duration={site.videoDuration}
              alt={slot(locale, "hiw.video.h2")}
              placeholder={slot(locale, "hiw.video.chip")}
              playLabel={slot(locale, "hiw.video.h2")}
            />
          ) : null}
          <p className="sr">{slot(locale, "hiw.video.transcript")}</p>
        </div>
      </section>
      <section className="sec">
        <div className="wrap">
          <h2 className="h2">{slot(locale, "hiw.faq.h2")}</h2>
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
