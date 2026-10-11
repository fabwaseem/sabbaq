import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeckArticle, SlotList } from "@/components/DeckArticle";
import { FaqList } from "@/components/FaqList";
import { ShadowLive } from "@/components/Snippets";
import { Container, Section, SectionHeader, balanceCols } from "@/components/ui/primitives";
import { LiteYouTube } from "@/components/LiteYouTube";
import { isLocale, site, type Locale } from "@/lib/config";
import { slot } from "@/lib/deck";
import { faqNode, pageMetadata, webPageNode } from "@/lib/seo";
import { siteNumbers } from "@/lib/site-numbers";

const SETUP_STEPS = [1, 2, 3, 4, 5, 6, 7] as const;
const OPTIONAL_SETUP = new Set([3, 4]);
const FLOW_STEPS = [1, 2, 3, 4, 5] as const;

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

function setupSteps(locale: Locale) {
  return SETUP_STEPS.map((n) => ({
    n,
    optional: OPTIONAL_SETUP.has(n),
    name: slot(locale, `hiw.setup.s${n}.t`),
    text: slot(locale, `hiw.setup.s${n}.b`),
  }));
}

export default async function HowItWorksPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const steps = setupSteps(locale);
  const ar = locale === "ar";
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
      inLanguage: locale,
      step: steps.map((step) => ({
        "@type": "HowToStep",
        position: step.n,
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
      pageClass="hiw"
      h1={slot(locale, "hiw.h1")}
      lede={slot(locale, "hiw.sub")}
      eyebrow={ar ? "كيف يعمل" : "How it works"}
      cta={slot(locale, "hiw.cta")}
      closeKicker={ar ? "التالي" : "Next"}
      graph={graph}
      closeH={slot(locale, "hiw.close.h2")}
      closeBody={slot(locale, "hiw.close.body")}
      closeCta={slot(locale, "hiw.close.cta")}
    >
      <Section id="flow" labelledBy="flow-h">
        <Container>
          <SectionHeader id="flow-h" kicker={ar ? "المسار" : "The path"} title={slot(locale, "hiw.flow.h2")} lede={slot(locale, "hiw.flow.mock")} />
          <ol className="lead-flow" data-cols={balanceCols(FLOW_STEPS.length)} aria-labelledby="flow-h">
            {FLOW_STEPS.map((n) => (
              <li key={n} id={n === 4 ? "routing" : undefined}>
                <span className="n tnum">{String(n).padStart(2, "0")}</span>
                <h3>{slot(locale, `hiw.flow.s${n}.t`)}</h3>
                <p>{slot(locale, `hiw.flow.s${n}.b`)}</p>
              </li>
            ))}
          </ol>
        </Container>
      </Section>
      <Section id="setup" labelledBy="setup-h">
        <Container>
          <SectionHeader id="setup-h" kicker={ar ? "الإعداد" : "Setup"} title={slot(locale, "hiw.setup.h2")} lede={slot(locale, "hiw.setup.intro")} />
          <ol className="setup-timeline" data-cols={balanceCols(steps.length)} aria-labelledby="setup-h">
            {steps.map((step) => (
              <li key={step.n} className={step.optional ? "is-optional" : undefined}>
                <span className="mark tnum">{String(step.n).padStart(2, "0")}</span>
                <div>
                  <h3>{step.name}</h3>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </Container>
      </Section>
      <Section id="sla" labelledBy="sla-h">
        <Container>
          <SectionHeader id="sla-h" kicker={ar ? "المهلة" : "The clock"} title={slot(locale, "hiw.sla.h2")} lede={slot(locale, "hiw.sla.body")} />
          <div className="sla-panel is-clock card-dark">
            <p className="sla-clock tnum">{siteNumbers.sla}</p>
          </div>
        </Container>
      </Section>
      <Section id="number">
        <Container>
          <SectionHeader kicker={ar ? "ما يلزمكم" : "You need"} title={slot(locale, "hiw.need.h2")} />
          <SlotList icons items={[1, 2, 3, 4, 5, 6].map((n) => slot(locale, `hiw.need.${n}`))} />
        </Container>
      </Section>
      <Section labelledBy="live-h">
        <Container>
          <SectionHeader id="live-h" kicker={ar ? "وضع الظل" : "Shadow mode"} title={slot(locale, "hiw.live.h2")} lede={slot(locale, "hiw.live.body")} />
          <ShadowLive locale={locale} />
        </Container>
      </Section>
      <Section id="demo">
        <Container>
          <SectionHeader kicker={ar ? "عرض توضيحي" : "Demo"} title={slot(locale, "hiw.video.h2")} />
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
        </Container>
      </Section>
      <Section id="faq">
        <Container>
          <SectionHeader kicker={ar ? "أسئلة" : "Questions"} title={slot(locale, "hiw.faq.h2")} />
          <FaqList items={faqs} />
        </Container>
      </Section>
    </DeckArticle>
  );
}
