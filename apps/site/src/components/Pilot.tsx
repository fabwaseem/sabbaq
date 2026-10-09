import { Reveal } from "./Reveal";
import { Arrow, Check } from "./Icons";
import { Rich } from "./Rich";
import { TrackedLink } from "./TrackedLink";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

export function Pilot({ locale, copy }: { locale: Locale; copy: Dict }) {
  const s4 = copy.s4 as Dict;
  const tl = s4.tl as [string, string][];
  const incl = s4.incl as string[];
  const terms = s4.terms as [string, string][];
  const fine = [text(s4.fine), text(s4.fine_append)].filter(Boolean).join(" ");
  return (
    <section className="sec pilot" id="pilot">
      <div className="wrap">
        <Reveal className="sec-head">
          <span className="kick">{text(s4.kick)}</span>
          <h2 className="h2">
            <Rich html={text(s4.h)} />
          </h2>
          <p className="lede">{text(s4.lede)}</p>
        </Reveal>
        <div className="offer-grid">
          <Reveal className="price">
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
            <div style={{ height: 40 }} />
            <TrackedLink className="btn btn-primary" href="#request" event="cta_book_demo" eventParams={{ section: "pilot", locale }}>
              {text(s4.btn)}
              <Arrow />
            </TrackedLink>
            <p className="after-pilot">
              <Rich html={text(s4.after_pilot)} />
            </p>
          </Reveal>
          <Reveal className="incl" delay={80}>
            <h3>{text(s4.incl_h)}</h3>
            <ul>
              {incl.map((item) => (
                <li key={item}>
                  <Check />
                  <span>
                    <Rich html={item} />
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
                  <b>{title}</b>
                  <Rich html={body} />
                </div>
              ))}
            </div>
            <p className="fine">
              <Rich html={fine} />
            </p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
