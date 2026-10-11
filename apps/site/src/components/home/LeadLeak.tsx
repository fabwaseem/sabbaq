import { AppLink } from "../chrome/AppLink";
import { InfoTip } from "./InfoTip";
import { Reveal } from "../content/Reveal";
import { Rich } from "../content/Rich";
import { Container, Section, SectionHeader } from "../ui/primitives";
import type { Locale } from "@/lib/config";
import { slot } from "@/lib/deck";
import { text, type Dict } from "@/lib/types";

export function LeadLeak({ locale, copy }: { locale: Locale; copy: Dict }) {
  const s1 = copy.s1 as Dict;
  const stats = s1.stats as [string, string, string, number][];
  const hot = s1.hot as [string, string, string];
  const after = s1.after as [string, string];
  const src = s1.src as Record<string, string>;
  const notes = s1.notes as string[];
  return (
    <Section className="problem" id="lead-leak">
      <Container>
        <Reveal>
          <SectionHeader
            align="start"
            kicker={text(s1.kick)}
            title={slot(locale, "home.s03.h1")}
            lede={`${text(s1.h)} ${text(s1.lede)}`}
          />
        </Reveal>
        <div className="leak">
          <Reveal className="case card">
            <div className="src-h">
              <InfoTip label={locale === "ar" ? "المصدر 1" : "Source 1"} side="below">
                <Rich html={notes[0] ?? ""} />
              </InfoTip>
              <Rich html={src["1"]} />
              <InfoTip label={locale === "ar" ? "ملاحظة" : "Note"} side="below">
                {slot(locale, "home.s09.disclaimer")}{" "}
                <AppLink href={`/${locale}/property-finder-bayut-leads`}>{locale === "ar" ? "كيف يصل العميل" : "How a portal lead arrives"}</AppLink>
              </InfoTip>
            </div>
            <div className="trio">
              {stats.map(([n, unit, body]) => (
                <div className="stat" key={body}>
                  <div className="n">
                    <Rich html={n} />
                    {unit ? (
                      <small>
                        <Rich html={unit} />
                      </small>
                    ) : null}
                  </div>
                  <p>{body}</p>
                </div>
              ))}
            </div>
            <div className="after">
              <span className="n">
                <Rich html={after[0]} />
              </span>
              <span>{after[1]}</span>
            </div>
          </Reveal>
          <Reveal className="stat hot card-dark" delay={120}>
            <div className="src-h">
              <InfoTip label={locale === "ar" ? "المصدر 2" : "Source 2"} side="below">
                <Rich html={notes[1] ?? ""} />
              </InfoTip>
              <Rich html={src["2"]} />
            </div>
            <div className="n">
              <Rich html={hot[0]} />
            </div>
            <div className="n2">
              <Rich html={hot[1]} />
            </div>
            <p>
              <Rich html={hot[2]} />
            </p>
          </Reveal>
        </div>
      </Container>
    </Section>
  );
}
