import { AppLink } from "@/components/AppLink";
import { BookForm } from "@/components/BookForm";
import { JsonLd } from "@/components/JsonLd";
import { Shell } from "@/components/Shell";
import { TrackedLink } from "@/components/TrackedLink";
import { Conversation } from "@/components/home/Conversation";
import { LeadEngine } from "@/components/scene/LeadEngine";
import { signupHref, site, type Locale } from "@/lib/config";
import { homeFaqs, slot, slotList } from "@/lib/deck";
import type { FoundingState } from "@/lib/founding";
import { homeGraph } from "@/lib/seo";
import {
  aed,
  foundingTrialCaps,
  planLimitLines,
  planTeamLine,
  siteNumbers,
  standardTrialCaps,
  trialCapNote,
} from "../../../../../content/site/site-numbers";

const HEADLINE = {
  en: "Every property enquiry deserves an answer.",
  ar: "كل استفسار عقاري يستحق جواباً.",
} as const;

const BRIEF_SUB = {
  en: "Your WhatsApp AI lead desk for Dubai real estate. Respond in Arabic or English, qualify prospects, and route every enquiry to the right agent, day or night.",
  ar: "مكتب استقبال استفسارات واتساب لعقارات دبي. ردّوا بالعربية أو الإنجليزية، أهّلوا العميل، وأحيلوا كل استفسار إلى الوكيل المناسب، ليلاً أو نهاراً.",
} as const;

const CAPS = {
  en: ["24/7 response", "Arabic and English", "Lead qualification", "Agent handoff"],
  ar: ["رد على مدار الساعة", "العربية والإنجليزية", "تأهيل العميل", "إحالة إلى الوكيل"],
} as const;

const PLANS = ["starter", "growth", "scale", "enterprise"] as const;

export function HomePage({ locale, founding }: { locale: Locale; founding: FoundingState }) {
  const href = (path: string) => `/${locale}${path}`;
  const other: Locale = locale === "en" ? "ar" : "en";
  const stages = [1, 2, 3, 4, 5].map((n) => ({
    title: slot(locale, `hiw.flow.s${n}.t`),
    body: slot(locale, `hiw.flow.s${n}.b`),
  }));
  const faqs = homeFaqs(locale);
  const sourced = [1, 2, 3]
    .map((n) => ({ value: slot(locale, `home.s04.stat${n}.value`), cap: slot(locale, `home.s04.stat${n}.cap`), src: slot(locale, `home.s04.src${n}`) }))
    .filter((item) => item.value && item.cap);

  return (
    <Shell locale={locale} langHref={`/${other}`}>
      <JsonLd graph={homeGraph(site.canonicalOrigin, locale)} />
      <main id="content">
        {founding.open ? (
          <p className="founding-bar">
            <span>{slot(locale, "home.s01.bar")}</span>
            {founding.spotsLeft != null ? <bdi className="ltr">{slot(locale, "home.s01.chip", { x: founding.spotsLeft })}</bdi> : null}
            <AppLink href={href("/pricing#founding")}>{slot(locale, "home.s01.link")}</AppLink>
          </p>
        ) : null}

        <section className="hero">
          <div className="wrap hero-grid">
            <div className="hero-copy">
              <p className="eyebrow">{locale === "ar" ? "عقارات دبي" : "Dubai real estate"}</p>
              <h1>{HEADLINE[locale]}</h1>
              <p className="lede">{BRIEF_SUB[locale]}</p>
              <p className="positioning">{slot(locale, "home.s03.sub")}</p>
              <div className="cta-row">
                <TrackedLink className="btn btn-forest" href={href("/book")} event="cta_book_demo" eventParams={{ section: "hero", locale }}>
                  {slot(locale, "home.s03.cta2")}
                </TrackedLink>
                <AppLink className="btn btn-ghost" href={href("/how-it-works#flow")}>
                  {locale === "ar" ? "شاهدوا طريقة العمل" : "Watch how it works"}
                </AppLink>
              </div>
              <ul className="caps">
                {CAPS[locale].map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p className="fine">{slot(locale, "home.s03.reassure")}</p>
            </div>
            <LeadEngine labels={stages.map((stage) => stage.title)} />
          </div>
        </section>

        <section className="section" id="problem">
          <div className="wrap">
            <h2>{slot(locale, "home.s04.h2")}</h2>
            <p className="lede">{slot(locale, "home.s04.intro")}</p>
            <div className="split">
              <div className="panel">
                <h3>{locale === "ar" ? "مثال موثّق، وليس متوسط السوق" : "A sourced example, not a market average"}</h3>
                {sourced.map((item) => (
                  <figure key={item.value}>
                    <bdi className="stat ltr">{item.value}</bdi>
                    <figcaption>
                      <p>{item.cap}</p>
                      <p className="fine">{item.src}</p>
                    </figcaption>
                  </figure>
                ))}
              </div>
              <div className="panel panel-dark">
                <p className="eyebrow">{locale === "ar" ? "ضمان سبّاق" : "Sabbaq guarantee"}</p>
                <h3>{slot(locale, "home.s04.g.title")}</h3>
                <p>{slot(locale, "home.s04.g.body")}</p>
                <AppLink href={href("/guarantee")}>{slot(locale, "home.s04.g.page")}</AppLink>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="journey">
          <div className="wrap">
            <h2>{slot(locale, "hiw.flow.h2")}</h2>
            <p className="fine">{slot(locale, "hiw.flow.mock")}</p>
            <ol className="stages">
              {stages.map((stage, index) => (
                <li key={stage.title}>
                  <bdi className="ltr n">{String(index + 1).padStart(2, "0")}</bdi>
                  <h3>{stage.title}</h3>
                  <p>{stage.body}</p>
                </li>
              ))}
            </ol>
            <AppLink className="text-link" href={href("/how-it-works")}>
              {slot(locale, "home.s05.link")}
            </AppLink>
          </div>
        </section>

        <section className="section" id="demo">
          <div className="wrap split align-start">
            <div>
              <h2>{slot(locale, "home.s03.mock.transcript")}</h2>
              <p className="lede">{slot(locale, "home.s05.intro")}</p>
              <p className="fine">{slot(locale, "home.s03.mock.label")}</p>
            </div>
            <Conversation locale={locale} />
          </div>
        </section>

        <section className="section section-dark" id="workspace">
          <div className="wrap">
            <h2>{slot(locale, "home.s08.h2")}</h2>
            <p className="fine">{slot(locale, "home.s08.hint")}</p>
            <div className="workspace">
              <div>
                <p className="eyebrow">{slot(locale, "home.s09.row1")}</p>
                <p>{slot(locale, "home.s09.src.names")}</p>
                <p className="fine">{slot(locale, "home.s09.src.cap")}</p>
                <ul className="chips">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <li key={n}>{slot(locale, `home.s09.chip${n}`)}</li>
                  ))}
                </ul>
                <p className="fine">{slot(locale, "home.s09.disclaimer")}</p>
              </div>
              <div className="desk">
                <header>
                  <strong>{slot(locale, "home.s03.mock.header")}</strong>
                  <span>{slot(locale, "home.s03.mock.b5")}</span>
                </header>
                <dl>
                  <div>
                    <dt>{locale === "ar" ? "الحالة" : "Status"}</dt>
                    <dd>{slot(locale, "home.s06.approve")}</dd>
                  </div>
                  <div>
                    <dt>{locale === "ar" ? "الوكيل" : "Agent"}</dt>
                    <dd>{locale === "ar" ? "عمر · دبي هيلز" : "Omar · Dubai Hills"}</dd>
                  </div>
                  <div>
                    <dt>{locale === "ar" ? "المعاينة" : "Viewing"}</dt>
                    <dd>{slot(locale, "hiw.flow.s5.t")}</dd>
                  </div>
                </dl>
                <ul>
                  {slotList(locale, "home.s08.btns").map((label) => (
                    <li key={label}>{label}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="reliability">
          <div className="wrap">
            <h2>{slot(locale, "home.s06.h2")}</h2>
            <p className="lede">{slot(locale, "home.s06.body")}</p>
            <div className="split">
              <article className="panel">
                <h3>{locale === "ar" ? "التجربة القياسية" : "Standard trial"}</h3>
                <p>
                  <bdi className="ltr">{siteNumbers.trialDays}</bdi> {locale === "ar" ? "يوماً، مجاناً، في وضع الظل. المالك يعتمد كل رد قبل إرساله." : "days, free, in shadow mode. The owner approves every reply before it is sent."}
                </p>
                <p>{standardTrialCaps(locale)}</p>
              </article>
              <article className="panel">
                <h3>{locale === "ar" ? "عرض التأسيس" : "Founding offer"}</h3>
                <p>{slot(locale, "home.s01.bar")}</p>
                <p>{foundingTrialCaps(locale)}</p>
                <p className="fine">{slot(locale, "home.s12.foot")}</p>
              </article>
            </div>
            <p className="fine">{trialCapNote(locale)}</p>
            <div className="split trust">
              <div>
                <h3>{slot(locale, "home.s10.col1")}</h3>
                <ul>
                  {[1, 2, 3, 4, 8, 5, 6, 7].map((n) => (
                    <li key={n}>{slot(locale, `home.s10.y${n}`)}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3>{slot(locale, "home.s10.col2")}</h3>
                <ul>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <li key={n}>{slot(locale, `home.s10.n${n}`)}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="evidence">
          <div className="wrap">
            <h2>{locale === "ar" ? "ما يمكنكم قياسه أثناء التجربة" : "What you can measure in the trial"}</h2>
            <p className="lede">{slot(locale, "home.s08.hint")}</p>
            <ul className="measure-list">
              {[1, 2, 3, 4].map((n) => (
                <li key={n}>{slot(locale, `home.s08.b${n}`)}</li>
              ))}
            </ul>
          </div>
        </section>

        <section className="section" id="pricing">
          <div className="wrap">
            <h2>{slot(locale, "home.s11.h2")}</h2>
            <p className="lede">{slot(locale, "home.s11.all")}</p>
            <div className="plans">
              {PLANS.map((id) => {
                const price = siteNumbers.plans[id].price;
                const name = slot(locale, id === "enterprise" ? "pricing.d1.ent.name" : `pricing.d1.${id}.name`);
                return (
                  <article key={id} className={id === "growth" ? "plan is-main" : "plan"}>
                    <p className="plan-flag">{id === "growth" ? slot(locale, "home.s11.popular") : planTeamLine(locale, id)}</p>
                    <h3>{name}</h3>
                    <p className="price">
                      {id === "enterprise" ? (locale === "ar" ? "من " : "From ") : null}
                      <bdi className="ltr">AED {aed(price)}</bdi>
                      <span>{locale === "ar" ? "/شهر" : "/mo"}</span>
                    </p>
                    <ul>
                      {planLimitLines(locale, id).map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                    <TrackedLink
                      className={id === "enterprise" ? "btn btn-ghost" : "btn btn-forest"}
                      href={id === "enterprise" ? href("/book") : signupHref(locale, undefined, { plan: id })}
                      event={id === "enterprise" ? "cta_book_demo" : "cta_start_trial"}
                      eventParams={{ section: "pricing", locale }}
                    >
                      {id === "enterprise" ? slot(locale, "pricing.d1.ent.cta") : slot(locale, "pricing.d1.card.cta")}
                    </TrackedLink>
                  </article>
                );
              })}
            </div>
            <p className="fine">{slot(locale, "home.s11.foot")}</p>
            <p className="fine">{slot(locale, "pricing.d1.x.setup")}</p>
          </div>
        </section>

        <section className="section" id="faq">
          <div className="wrap narrow">
            <h2>{slot(locale, "home.s13.h2")}</h2>
            <div className="faq">
              {faqs.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
            <AppLink className="text-link" href={href("/faq")}>
              {slot(locale, "home.s13.link")}
            </AppLink>
          </div>
        </section>

        <section className="section section-dark final" id="book">
          <div className="wrap split align-start">
            <div>
              <h2>{slot(locale, "home.s14.h2")}</h2>
              <p className="lede">{slot(locale, "home.s14.body")}</p>
              <p>{locale === "ar" ? "شاهدوا كيف يتولى سبّاق استفساراً عقارياً، ويؤهّل العميل، ويُشرك الوكيل المناسب." : "See how Sabbaq handles a property enquiry, qualifies the prospect, and gets the right agent involved."}</p>
              {site.bookingUrl ? (
                <p>
                  <a href={site.bookingUrl}>{slot(locale, "home.s14.calendly") || (locale === "ar" ? "رابط الحجز" : "Booking link")}</a>
                </p>
              ) : null}
            </div>
            <div>
              <BookForm locale={locale} pagePath={`/${locale}`} />
              <p className="fine">
                <AppLink href={href("/privacy")}>{slot(locale, "home.s14.consent")}</AppLink>
              </p>
            </div>
          </div>
        </section>
      </main>
    </Shell>
  );
}
