import { Container, Section } from "../ui/primitives";
import { Seal } from "../brand/Seal";
import { Arrow, Play } from "../Icons";
import { HeroChat } from "./HeroChat";
import { Rich } from "../content/Rich";
import { TrackedLink } from "../chrome/TrackedLink";
import type { Locale } from "@/lib/config";
import { getCopy } from "@/lib/copy";
import { text, type Dict } from "@/lib/types";

function assistantReply(locale: Locale): string {
  const phone = getCopy(locale).phone as Dict;
  const msgs = phone.msgs as unknown[];
  const ai = msgs[1] as [string, string, string, string];
  return ai[2];
}

export function Hero({ locale, copy }: { locale: Locale; copy: Dict }) {
  const facts = copy.facts as [string, string][];
  return (
    <Section variant="hero" labelledBy="h1">
      <Container className="hero-grid">
        <div className="hero-copy">
          <h1 id="h1">
            <span className="kick">{text(copy.kick)}</span>
            <span className="hero-line">
              <Rich html={text(copy.h1)} />
            </span>
          </h1>
          <p className="sub">
            <Rich html={text(copy.sub)} />
          </p>
          <p className="fine">{text(copy.inbound)}</p>
          <div className="ctas">
            <TrackedLink className="btn btn-primary" href="#request" event="cta_book_demo" eventParams={{ section: "hero", locale }}>
              <Rich html={text(copy.cta1)} />
              <span className="ic-nest">
                <Arrow />
              </span>
            </TrackedLink>
            <TrackedLink className="btn btn-ghost" href="#demo" event="cta_watch_video" eventParams={{ section: "hero", locale }}>
              <Play />
              {text(copy.cta2)}
            </TrackedLink>
          </div>
        </div>
        <HeroChat locale={locale} copy={copy} replyAr={assistantReply("ar")} replyEn={assistantReply("en")} />
      </Container>
      <Container className="hero-foot">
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
      </Container>
    </Section>
  );
}
