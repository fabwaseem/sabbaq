import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppLink } from "@/components/AppLink";
import { DeckArticle } from "@/components/DeckArticle";
import { Check, Cross } from "@/components/Icons";
import { Container, Grid, Section, SectionHeader } from "@/components/ui/primitives";
import { EmailText } from "@/components/EmailText";
import { isLocale, site } from "@/lib/config";
import { slot, slotList } from "@/lib/deck";
import { pageMetadata, webPageNode } from "@/lib/seo";

const STEPS = [1, 2, 3] as const;
const EXAMPLE = [1, 2, 3, 4, 5, 6] as const;
const COVERS = [1, 2, 3, 4, 5] as const;
const EXCLUSIONS = [1, 2, 3, 4, 5, 6, 7] as const;

function coverHeads(heading: string): [string, string] {
  const [first = heading, rest = heading] = heading.split(/,\s*|،\s*/);
  const second = rest.replace(/^(?:and |و)/, "").trim();
  const cap = (value: string) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);
  return [first.trim(), cap(second)];
}

function workedChips(lines: string[], locale: "en" | "ar"): { value: string; label: string; word?: boolean }[] {
  const leads = lines[0]?.match(/\d{2,3}/g)?.at(-1) ?? "";
  const times = lines[2]?.match(/\d+:\d{2}/g) ?? [];
  const unique = [...new Set(times)];
  const median = times.at(-1) ?? "";
  const slowest = unique.length > 1 && unique.at(-1) === median ? unique.at(-2) : unique.at(-1);
  const reply = unique[0] && slowest ? `${unique[0]}–${slowest}` : (unique[0] ?? "");
  const labels = locale === "ar"
    ? ["العملاء", "زمن الرد", "الوسيط", "النتيجة"]
    : ["Leads", "Reply time", "Median", "Result"];
  const result = locale === "ar" ? "تحقق" : "Met";
  return [
    { value: leads, label: labels[0] },
    { value: reply, label: labels[1] },
    { value: median, label: labels[2] },
    { value: result, label: labels[3], word: true },
  ];
}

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
            {(() => {
              const lines = EXAMPLE.map((n) => slot(locale, `guar.ex.${n}`));
              const chips = workedChips(lines, locale);
              return (
                <>
                  <ul className="example-stats">
                    {chips.map((chip) => (
                      <li key={chip.label}>
                        <b className={chip.word ? "word" : "tnum"}>{chip.value}</b>
                        <span>{chip.label}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="example-notes">
                    {[lines[4], lines[5]].filter(Boolean).map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  </div>
                </>
              );
            })()}
          </div>
        </Container>
      </Section>
      <Section id="claim">
        <Container>
          <SectionHeader title={slot(locale, "guar.c.h2")} />
          <Grid className="trust-grid" cols={2}>
            <article className="trust">
              <h3>{coverHeads(slot(locale, "guar.c.h2"))[0]}</h3>
              <ol className="claim-steps">
                {COVERS.map((n) => (
                  <li key={n}>
                    <Check />
                    <span>
                      <EmailText text={slot(locale, `guar.c.y${n}`)} />
                    </span>
                  </li>
                ))}
              </ol>
            </article>
            <article className="trust never">
              <h3>{coverHeads(slot(locale, "guar.c.h2"))[1]}</h3>
              <ul className="exclusions">
                {EXCLUSIONS.map((n) => (
                  <li key={n}>
                    <Cross />
                    <span>{slot(locale, `guar.c.n${n}`)}</span>
                  </li>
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
