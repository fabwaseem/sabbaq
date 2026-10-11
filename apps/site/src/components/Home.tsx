import { AppLink } from "./AppLink";
import { ChatLive } from "./ChatLive";
import { FoundingBar } from "./FoundingBar";
import { Bolt, Clock, Inbox, Languages, Lock, Route, Shield, Users, WhatsApp } from "./Icons";
import { JsonLd } from "./JsonLd";
import { Shell } from "./Shell";
import { TrackedLink } from "./TrackedLink";
import { getCopy } from "@/lib/copy";
import { signupHref, site, type Locale } from "@/lib/config";
import { homeFaqs, slot, TRUST_YES_ORDER, trustYes } from "@/lib/deck";
import type { FoundingState } from "@/lib/founding";
import { faqNode, homeGraph } from "@/lib/seo";
import { aed, foundingBar, foundingPlaces, planTeaserLine, siteNumbers } from "@/lib/site-numbers";

const STEP_ICONS = [Inbox, Bolt, Users] as const;
const FEATURE_ICONS = [Languages, Clock, Route, Users, Shield, Inbox, Lock] as const;

const FAQ_PATHS = [
  "/faq/ai-assistant-reply-buyers-arabic",
  "/how-it-works#number",
  "/faq/does-meta-charge-for-ai-replies-whatsapp",
  "/faq/ai-assistant-wrong-answer-guardrails",
  "/how-it-works",
  "/security",
  "/guarantee",
  "/pricing#trial",
];

const closedFounding: FoundingState = { open: true, spotsLeft: null, total: siteNumbers.founding.total };

export function Home({ locale, founding = closedFounding }: { locale: Locale; founding?: FoundingState }) {
  const copy = getCopy(locale);
  const href = (path: string) => `/${locale}${path}`;
  const faqs = homeFaqs(locale);
  const chip = founding.open && founding.spotsLeft != null ? foundingPlaces(locale, founding.spotsLeft) : null;
  const graph = [
    ...homeGraph(site.siteUrl, locale),
    faqNode({
      siteUrl: site.siteUrl,
      locale,
      path: "",
      questions: faqs.map((item) => ({ name: item.q, text: item.a })),
    }),
  ];
  return (
    <Shell
      locale={locale}
      copy={copy}
      sticky
      banner={
        founding.open ? (
          <FoundingBar
            bar={foundingBar(locale)}
            chip={chip}
            linkLabel={slot(locale, "home.s01.link")}
            href={href("/pricing#founding")}
            closeLabel={slot(locale, "home.s01.close")}
          />
        ) : null
      }
    >
      <JsonLd graph={graph} />
      <main id="content" className="revamp">
        <section className="hero">
          <div className="wrap hero-grid">
            <div className="hero-copy">
              <p className="eyebrow">{slot(locale, "home.s03.eyebrow")}</p>
              <h1>{slot(locale, "home.s03.h1")}</h1>
              <p className="sub">{slot(locale, "home.s03.sub")}</p>
              <div className="hero-actions">
                <TrackedLink className="btn btn-primary" href={signupHref(locale, undefined, { src: "hero" })} event="cta_start_trial" eventParams={{ section: "hero", locale }}>
                  {slot(locale, "home.s03.cta1")}
                </TrackedLink>
                <TrackedLink className="btn btn-ghost" href={href("/book")} event="cta_book_demo" eventParams={{ section: "hero", locale }}>
                  {slot(locale, "home.s03.cta2")}
                </TrackedLink>
              </div>
              <p className="reassure">{slot(locale, "home.s03.reassure")}</p>
              <p className="fine" id="founding-note">{slot(locale, "home.s03.footnote")}</p>
            </div>
            <figure className="phone">
              <figcaption className="mock-kicker">{slot(locale, "home.s03.mock.label")}</figcaption>
              <ChatLive>
                <div className="screen">
                  <header>
                    <span className="av" aria-hidden="true">
                      <WhatsApp />
                    </span>
                    <b>{slot(locale, "home.s03.mock.header")}</b>
                  </header>
                  <div className="thread" aria-label={slot(locale, "home.s03.mock.transcript")}>
                    <p className="bubble">{slot(locale, "home.s03.mock.b1")}</p>
                    <span className="typing-pill" aria-hidden="true"><i /><i /><i /></span>
                    <p className="bubble out">{slot(locale, "home.s03.mock.b2")}</p>
                    <p className="bubble">{slot(locale, "home.s03.mock.b3")}</p>
                    <p className="bubble out">{slot(locale, "home.s03.mock.b4")}</p>
                    <p className="bubble sla tnum">{slot(locale, "home.s03.mock.b5")}</p>
                  </div>
                </div>
              </ChatLive>
            </figure>
          </div>
        </section>

        <section className="sec" id="problem">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "home.s04.h2")}</h2>
            <p className="lede">{slot(locale, "home.s04.intro")}</p>
            <div className="stat-grid">
              {[1, 2, 3].map((n) => (
                <article className="stat" key={n}>
                  <b className="tnum">{slot(locale, `home.s04.stat${n}.value`)}</b>
                  <span>{slot(locale, `home.s04.stat${n}.cap`)}</span>
                </article>
              ))}
            </div>
            <div className="sources">
              <p>{slot(locale, "home.s04.src1")}</p>
              <p>{slot(locale, "home.s04.src2")}</p>
              <p>{slot(locale, "home.s04.src3")}</p>
            </div>
            <article className="guarantee">
              <bdi className="sla-badge tnum">{slot(locale, "home.s04.g.badge")}</bdi>
              <h3>{slot(locale, "home.s04.g.title")}</h3>
              <p>{slot(locale, "home.s04.g.body")}</p>
              <p>{slot(locale, "home.s04.g.measure.label")}</p>
              <ol className="measure">
                <li>{slot(locale, "home.s04.g.m1")}</li>
                <li>{slot(locale, "home.s04.g.m2")}</li>
                <li>{slot(locale, "home.s04.g.m3")}</li>
              </ol>
              <p>
                <AppLink href={href("/guarantee")}>{slot(locale, "home.s04.g.page")}</AppLink>
                {" · "}
                <AppLink href={href("/refund#guarantee")}>{slot(locale, "home.s04.g.terms")}</AppLink>
              </p>
            </article>
          </div>
        </section>

        <section className="sec" id="how">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "home.s05.h2")}</h2>
            <p className="lede">{slot(locale, "home.s05.intro")}</p>
            <div className="step-grid">
              {[1, 2, 3].map((n) => {
                const Icon = STEP_ICONS[n - 1];
                return (
                  <article className="card" key={n}>
                    <span className="ico" aria-hidden="true"><Icon /></span>
                    <span className="n tnum">0{n}</span>
                    <h3>{slot(locale, `home.s05.t${n}`)}</h3>
                    <p>{slot(locale, `home.s05.b${n}`)}</p>
                  </article>
                );
              })}
            </div>
            <p className="fine">
              <AppLink href={href("/how-it-works")}>{slot(locale, "home.s05.link")}</AppLink>
            </p>
          </div>
        </section>

        <section className="sec">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "home.s06.h2")}</h2>
            <p className="lede">{slot(locale, "home.s06.body")}</p>
            <ol className="timeline">
              {[1, 2, 3, 4].map((n) => (
                <li key={n}>{slot(locale, `home.s06.tl${n}`)}</li>
              ))}
            </ol>
            <div className="pair">
              <span>{slot(locale, "home.s06.approve")}</span>
              <span>{slot(locale, "home.s06.edit")}</span>
            </div>
            <p className="fine">{slot(locale, "home.s06.tlnote")}</p>
            <p className="fine">
              <AppLink href={href("/how-it-works#demo")}>{slot(locale, "home.s06.cta")}</AppLink>
            </p>
          </div>
        </section>

        <section className="sec" id="features">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "home.s07.h2")}</h2>
            <div className="feature-grid">
              {[1, 2, 3, 4, 5, 6, 7].map((n) => {
                const Icon = FEATURE_ICONS[n - 1];
                return (
                  <article className="card" key={n}>
                    <span className="ico" aria-hidden="true"><Icon /></span>
                    <h3>{slot(locale, `home.s07.c${n}.t`)}</h3>
                    <p>{slot(locale, `home.s07.c${n}.b`)}</p>
                  </article>
                );
              })}
            </div>
            <p className="fine">
              <AppLink href={href("/how-it-works")}>{slot(locale, "home.s07.link")}</AppLink>
            </p>
          </div>
        </section>

        <section className="sec" id="sla">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "home.s08.h2")}</h2>
            <p className="fine">{slot(locale, "home.s08.hint")}</p>
            <ul className="points">
              {[1, 2, 3, 4].map((n) => (
                <li key={n}>{slot(locale, `home.s08.b${n}`)}</li>
              ))}
            </ul>
            <ul className="chips">
              {slot(locale, "home.s08.btns").split(" · ").map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
            <p className="fine">
              <AppLink href={href("/how-it-works#sla")}>{slot(locale, "home.s08.link")}</AppLink>
            </p>
          </div>
        </section>

        <section className="sec">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "home.s09.h2")}</h2>
            <div className="portal-rows">
              <h3>{slot(locale, "home.s09.row1")}</h3>
              <p>{slot(locale, "home.s09.src.names")}</p>
              <p className="fine">{slot(locale, "home.s09.src.cap")}</p>
              <h3>{slot(locale, "home.s09.row2")}</h3>
            </div>
            <ul className="chips">
              {[1, 2, 3, 4, 5].map((n) => (
                <li key={n}>{slot(locale, `home.s09.chip${n}`)}</li>
              ))}
              <li className="status">{slot(locale, "home.s09.status")}</li>
            </ul>
            <p className="fine">{slot(locale, "home.s09.disclaimer")}</p>
            <p className="fine">
              <AppLink href={href("/property-finder-bayut-leads")}>{slot(locale, "home.s09.links")}</AppLink>
            </p>
          </div>
        </section>

        <section className="sec">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "home.s10.h2")}</h2>
            <div className="trust-grid">
              <article className="trust">
                <h3>{slot(locale, "home.s10.col1")}</h3>
                <ul>
                  {TRUST_YES_ORDER.map((n) => {
                    const line = trustYes(locale, n);
                    return line ? <li key={n}>{line}</li> : null;
                  })}
                </ul>
              </article>
              <article className="trust never">
                <h3>{slot(locale, "home.s10.col2")}</h3>
                <ul>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <li key={n}>{slot(locale, `home.s10.n${n}`)}</li>
                  ))}
                </ul>
              </article>
            </div>
            <p className="fine">
              <AppLink href={href("/security")}>{slot(locale, "home.s10.link1")}</AppLink>
              {" · "}
              <AppLink href={href("/privacy")}>{slot(locale, "home.s10.link2")}</AppLink>
            </p>
          </div>
        </section>

        <section className="sec" id="pricing">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "home.s11.h2")}</h2>
            <p className="lede">{slot(locale, "home.s11.all")}</p>
            <div className="plan-tease">
              {(
                [
                  ["starter", "starter", false],
                  ["growth", "growth", true],
                  ["scale", "scale", false],
                  ["ent", "enterprise", false],
                ] as const
              ).map(([id, planId, popular]) => (
                <article key={id}>
                  <span className="pop">{popular ? slot(locale, "home.s11.popular") : ""}</span>
                  <strong>{slot(locale, id === "ent" ? "pricing.d1.ent.name" : `pricing.d1.${id}.name`)}</strong>
                  <p className="tnum">{slot(locale, "home.s11.price", { price: aed(siteNumbers.plans[planId].price) })}</p>
                  <p>{planTeaserLine(locale, planId)}</p>
                </article>
              ))}
            </div>
            <p className="fine">{slot(locale, "home.s11.foot")}</p>
            <p className="fine">
              <AppLink href={href("/pricing")}>{slot(locale, "home.s11.cta")}</AppLink>
            </p>
          </div>
        </section>

        {founding.open ? (
          <section className="sec" id="founding">
            <div className="wrap offer">
              <h2 className="h2">{slot(locale, "home.s12.h2")}</h2>
              {chip ? <p className="tnum">{chip}</p> : null}
              <ul>
                {[1, 2, 3, 4, 5].map((n) => (
                  <li key={n}>{slot(locale, `home.s12.o${n}`)}</li>
                ))}
              </ul>
              <h3>{slot(locale, "home.s12.ask.label")}</h3>
              <ul>
                {[1, 2, 3].map((n) => (
                  <li key={n}>{slot(locale, `home.s12.a${n}`)}</li>
                ))}
              </ul>
              <p className="fine">{slot(locale, "home.s12.foot")}</p>
              <TrackedLink className="btn btn-primary" href={signupHref(locale, undefined, { offer: "founding", src: "home-founding" })} event="cta_start_trial" eventParams={{ section: "founding", locale }}>
                {slot(locale, "home.s12.cta")}
              </TrackedLink>
            </div>
          </section>
        ) : null}

        <section className="sec" id="faq">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "home.s13.h2")}</h2>
            <div className="faq">
              {faqs.map((item, index) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>
                    <AppLink href={href(FAQ_PATHS[index])}>{item.a}</AppLink>
                  </p>
                </details>
              ))}
            </div>
            <p className="fine">
              <AppLink href={href("/faq")}>{slot(locale, "home.s13.link")}</AppLink>
            </p>
          </div>
        </section>

        <section className="sec closing" id="book">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "home.s14.h2")}</h2>
            <p className="lede">{slot(locale, "home.s14.body")}</p>
            <div className="hero-actions">
              <TrackedLink className="btn btn-primary" href={signupHref(locale, undefined, { src: "home-closing" })} event="cta_start_trial" eventParams={{ section: "close", locale }}>
                {slot(locale, "home.s14.cta1")}
              </TrackedLink>
              <TrackedLink className="btn btn-ghost-dark" href={href("/book")} event="cta_book_demo" eventParams={{ section: "close", locale }}>
                {slot(locale, "home.s14.cta2")}
              </TrackedLink>
            </div>
            <p className="fine">
              <AppLink href={href("/book")}>{slot(locale, "home.s14.calendly")}</AppLink>
            </p>
            <form className="card lead-form" action={href("/book")}>
              {(["name", "brokerage", "phone", "agents", "leads"] as const).map((field) => (
                <label key={field}>
                  {slot(locale, `home.s14.f.${field}`)}
                  <input name={field} autoComplete={field === "phone" ? "tel" : field === "name" ? "name" : "organization"} />
                  {field === "phone" ? <span className="fine">{slot(locale, "home.s14.f.phone.help")}</span> : null}
                </label>
              ))}
              <button className="btn btn-primary" type="submit">
                {slot(locale, "home.s14.f.submit")}
              </button>
              <p className="fine">
                <AppLink href={href("/privacy")}>{slot(locale, "home.s14.consent")}</AppLink>
              </p>
            </form>
          </div>
        </section>
      </main>
    </Shell>
  );
}
