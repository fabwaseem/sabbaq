import { Seal } from "./brand/Seal";
import { Arrow, Play } from "./Icons";
import { HeroChat } from "./HeroChat";
import { Rich } from "./Rich";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

export function Hero({ locale, copy }: { locale: Locale; copy: Dict }) {
  const facts = copy.facts as [string, string][];
  return (
    <section className="hero" aria-labelledby="h1">
      <div className="wrap">
        <div>
          <span className="kick on-dark">{text(copy.kick)}</span>
          <h1 id="h1">
            <Rich html={text(copy.h1)} />
          </h1>
          <p className="sub">{text(copy.sub)}</p>
          <div className="ctas">
            <a className="btn btn-primary" href="#request">
              {text(copy.cta1)}
              <Arrow />
            </a>
            <a className="btn btn-ghost-dark" href="#demo">
              <Play />
              {text(copy.cta2)}
            </a>
          </div>
          <p className="offer">
            <Seal />
            <span>
              <Rich html={text(copy.offer)} />
            </span>
          </p>
          <div className="facts">
            {facts.map(([n, label]) => (
              <div key={n}>
                <b>
                  <Rich html={n} />
                </b>
                <Rich html={label} />
              </div>
            ))}
          </div>
        </div>
        <HeroChat locale={locale} copy={copy} />
      </div>
      <div className="band" />
    </section>
  );
}
