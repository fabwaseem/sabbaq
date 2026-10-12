import { Reveal } from "../content/Reveal";
import { Container, Section, SectionHeader } from "../ui/primitives";
import { QualifyChips } from "../form/QualifyChips";
import { Rich } from "../content/Rich";
import { Bolt, Clock } from "../Icons";
import type { Locale } from "@/lib/config";
import { trustYes } from "@/lib/deck";
import { text, type Dict } from "@/lib/types";

/** The dark card already states the guardrail. Keep the approved sentence once, and the detail under it. */
function guardDetail(html: string): string {
  return html.replace(/<b>[\s\S]*?<\/b>\s*/, "");
}

const vignette = {
  en: { assistant: "Assistant", initials: "OK" },
  ar: { assistant: "المساعد", initials: "ع" },
} as const;

export function HowItWorks({ locale, copy }: { locale: Locale; copy: Dict }) {
  const s2 = copy.s2 as Dict;
  const steps = s2.steps as [string, string][];
  const v1 = s2.v1 as [string, string][];
  const v2 = s2.v2 as [string, number][];
  const v3 = s2.v3 as Dict;
  const slots = v3.slots as string[];
  const labels = vignette[locale];
  return (
    <Section className="how" id="how">
      <Container>
        <Reveal>
          <SectionHeader align="start" layout="row" title={text(s2.h)} lede={text(s2.lede)} />
        </Reveal>
        <div className="steps">
          <Reveal className="step wide card">
            <div className="step-copy">
              <span className="num" />
              <h3>{steps[0][0]}</h3>
              <p>{steps[0][1]}</p>
            </div>
            <div className="vig">
              <div className="sb-bubble sb-bubble--in">{v1[0][1]}</div>
              <div className="sb-bubble sb-bubble--ai">
                <div className="sb-bubble__label">{labels.assistant}</div>
                {v1[1][1]}
              </div>
            </div>
          </Reveal>
          <Reveal className="step card" delay={100}>
            <div className="step-copy">
              <span className="num" />
              <h3>{steps[1][0]}</h3>
              <p>
                <Rich html={steps[1][1]} />
              </p>
            </div>
            <div className="vig">
              <QualifyChips items={v2} />
            </div>
          </Reveal>
          <Reveal className="step card" delay={200}>
            <div className="step-copy">
              <span className="num" />
              <h3>{steps[2][0]}</h3>
              <p>
                <Rich html={steps[2][1]} />
              </p>
            </div>
            <div className="vig">
              <div className="row">
                <div className="agent">
                  <i>{labels.initials}</i>
                  <div>
                    <b>{text(v3.agent)}</b>
                    <br />
                    <small style={{ color: "var(--sb-c-steel)" }}>{text(v3.role)}</small>
                  </div>
                </div>
                <span className="sla sla-l">
                  <Clock />
                  {text(v3.sla)}
                </span>
              </div>
              <div className="slot">
                {slots.map((slot, index) => (
                  <span key={slot} className={index === 1 ? "on" : ""}>
                    <Rich html={slot} />
                  </span>
                ))}
              </div>
            </div>
          </Reveal>
        </div>
        <Reveal className="guard" delay={120}>
          <Bolt />
          <div>
            <ul className="guard-facts">
              <li>{trustYes(locale, 4)}</li>
              <li>{trustYes(locale, 8)}</li>
            </ul>
            <p>
              <b>{trustYes(locale, 5)}</b>
              <Rich html={guardDetail(text(s2.guard))} />
            </p>
          </div>
        </Reveal>
      </Container>
    </Section>
  );
}
