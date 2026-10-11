import { AppLink } from "../chrome/AppLink";
import { InfoTip } from "./InfoTip";
import { Reveal } from "../content/Reveal";
import { Arrow, Check } from "../Icons";
import { Rich, stripSoon } from "../content/Rich";
import { Container, Section, SectionHeader } from "../ui/primitives";
import type { Locale } from "@/lib/config";
import { planTeaserLine, type PublicPlanId } from "@/lib/site-numbers";
import { text, type Dict } from "@/lib/types";

const TEASE: PublicPlanId[] = ["starter", "growth", "scale", "enterprise"];

export function Pilot({ locale, copy }: { locale: Locale; copy: Dict }) {
  const s4 = copy.s4 as Dict;
  const tl = s4.tl as [string, string][];
  const incl = s4.incl as string[];
  const terms = s4.terms as [string, string][];
  const fine = [text(s4.fine), text(s4.fine_append)].filter(Boolean).join(" ");
  return (
    <Section className="pilot" id="pilot">
      <Container>
        <Reveal>
          <SectionHeader align="start" title={<Rich html={text(s4.h)} />} lede={<Rich html={text(s4.lede)} />} />
        </Reveal>
        <div className="offer-grid">
          <Reveal className="price card-dark">
            <span className="tier">{text(s4.tier)}</span>
            <div className="amt">
              <span className="cur">{text(s4.cur)}</span>
              <b className="ltr">{text(s4.amt)}</b>
            </div>
            <div className="per">
              <Rich html={text(s4.per)} />
            </div>
            <div className="timeline">
              <div className="tl">
                <i />
                <i />
              </div>
              <div className="tk">
                {tl.map(([title, body]) => (
                  <div key={title}>
                    <i />
                    <span>
                      <b>
                        <Rich html={title} />
                      </b>
                      {" · "}
                      {body}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <ul className="plan-tease">
              {TEASE.map((id) => (
                <li key={id}>{planTeaserLine(locale, id)}</li>
              ))}
            </ul>
            <AppLink className="btn btn-primary" href="#request">
              {text(s4.btn)}
              <span className="ic-nest">
                <Arrow />
              </span>
            </AppLink>
            <p className="after-pilot">
              <Rich html={text(s4.after_pilot)} />
            </p>
          </Reveal>
          <Reveal className="incl card" delay={120}>
            <h3>{text(s4.incl_h)}</h3>
            <ul>
              {incl.map((item) => (
                <li key={item}>
                  <Check />
                  <span>
                    <Rich html={stripSoon(item)} />
                  </span>
                </li>
              ))}
            </ul>
            <div className="guarantee">
              <div className="badge">
                <b className="ltr">{text(s4.g_badge)}</b>
                <small>{text(s4.g_small)}</small>
              </div>
              <div>
                <h4>{text(s4.g_h)}</h4>
                <p>
                  <Rich html={text(s4.g_p)} />
                </p>
              </div>
            </div>
            <div className="terms">
              {terms.map(([title, body]) => (
                <div key={title}>
                  <b>
                    {title}
                    <InfoTip label={title}>
                      <Rich html={body} />
                    </InfoTip>
                  </b>
                </div>
              ))}
            </div>
            <p className="fine">
              <InfoTip label={locale === "ar" ? "تفاصيل الأسعار" : "Pricing details"}>
                <Rich html={fine} />
              </InfoTip>
            </p>
          </Reveal>
        </div>
      </Container>
    </Section>
  );
}
