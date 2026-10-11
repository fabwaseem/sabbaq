import { AppLink } from "./AppLink";
import { Arrow, Bolt, Check, Clock, WhatsApp } from "./Icons";
import { FaqList } from "./FaqList";
import { JsonLd } from "./JsonLd";
import { Reveal } from "./Reveal";
import { Rich, stripSoon } from "./Rich";
import { Shell } from "./Shell";
import { TrackedLink } from "./TrackedLink";
import { Container, Section, SectionHeader } from "./ui/primitives";
import { getCopy } from "@/lib/copy";
import { legalHref, signupHref, site, type Locale } from "@/lib/config";
import { pricingFaqs, slot, slotList } from "@/lib/deck";
import type { FoundingState } from "@/lib/founding";
import { META_PRICING_URL, PLAN_PRICE, pricingCopy, type PricingPlan } from "@/lib/plans";
import { pricingGraph } from "@/lib/seo";
import { aed, overageNote, siteNumbers, trialCapNote, trialUsageNote } from "@/lib/site-numbers";

function money(locale: Locale, id: PricingPlan["id"], from: boolean): string {
  const price = PLAN_PRICE[id].display;
  if (locale === "ar") {
    const amount = `<bdi dir="ltr">${price}</bdi>`;
    return from ? `ابتداءً من ${amount} درهماً` : `${amount} درهماً`;
  }
  return from ? `From AED ${price}` : `AED ${price}`;
}

export function Pricing({ locale, founding }: { locale: Locale; founding?: FoundingState }) {
  const page = pricingCopy(locale);
  const copy = getCopy(locale);
  const booking = site.bookingUrl;
  const trialHref = signupHref(locale);
  const demoHref = booking ?? `/${locale}/book`;
  const demoExternal = Boolean(booking);
  const plans = page.plans.filter((plan) => plan.id !== "enterprise");
  const enterprise = page.plans.find((plan) => plan.id === "enterprise");
  const faqs = pricingFaqs(locale);
  const compare = slotList(locale, "pricing.d1.cmp.vals");
  const [setupTok = "", agents5 = "", agents20 = "", unlimited = "", numbers10 = "", customTok = "", agreedTok = "", crmTok = "", extraTok = ""] = compare;
  const annualParts = page.annual.split(/(?<=\.)\s+/);
  const overParts = page.overage.split(/(?<=\.)\s+/);

  const cta = (plan: PricingPlan, className: string) => {
    const href = plan.cta === "demo" ? demoHref : trialHref;
    const event = plan.cta === "demo" ? "cta_pricing_demo" : "cta_pricing_trial";
    return (
      <TrackedLink
        className={className}
        href={href}
        event={event}
        eventParams={{ section: "plan", locale, plan: plan.id }}
        {...(plan.cta === "demo" && demoExternal ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        <span className="btn-copy">
          <Rich html={plan.cta === "demo" ? page.demoCta : page.trialCta} />
        </span>
        <span className="ic-nest">
          <Arrow />
        </span>
      </TrackedLink>
    );
  };

  return (
    <Shell locale={locale} copy={copy} suffix="/pricing" founding={founding}>
      <JsonLd graph={pricingGraph(site.siteUrl, locale)} />
      <main id="content" className="pricing">
        <Section className="pricing-top" labelledBy="pricing-h">
          <Container>
            <nav className="crumbs" aria-label={locale === "ar" ? "مسار الصفحة" : "Breadcrumb"}>
              <AppLink href={`/${locale}`}>{page.home}</AppLink>
              <span aria-hidden="true">/</span>
              <span>{page.h1}</span>
            </nav>
            <span className="kick">{locale === "ar" ? "الأسعار" : "Pricing"}</span>
            <h1 id="pricing-h">{page.h1}</h1>
            <p className="lede">
              <Rich html={page.sub} />
            </p>
            <p className="fine">
              <Rich html={slot(locale, "pricing.d1.vat")} />
            </p>
          </Container>
        </Section>

        <Section className="plans" labelledBy="pricing-h">
          <Container>
            <div className="plan-grid">
              {plans.map((plan, index) => {
                const price = PLAN_PRICE[plan.id];
                return (
                  <Reveal key={plan.id} className={plan.id === "growth" ? "plan is-popular" : "plan"} delay={index * 90}>
                    <p className="plan-badge">{plan.id === "growth" ? page.popular : ""}</p>
                    <h3>{plan.name}</h3>
                    <p className="who">
                      <Rich html={plan.who} />
                    </p>
                    <p className="amt">
                      <Rich html={money(locale, plan.id, plan.from)} />
                    </p>
                    <p className="per">
                      {page.per}
                      {" · "}
                      <Rich html={page.usd(price.usd)} />
                      {plan.from ? "+" : ""}
                    </p>
                    <ul>
                      {plan.features.map((feature) => (
                        <li key={feature}>
                          <Check />
                          <span>
                            <Rich html={stripSoon(feature)} />
                          </span>
                        </li>
                      ))}
                    </ul>
                    {cta(plan, "btn btn-primary")}
                  </Reveal>
                );
              })}
            </div>
            {enterprise ? (
              <Reveal className="plan-enterprise" delay={120}>
                <div className="pe-head">
                  <h3>{enterprise.name}</h3>
                  <p className="who">
                    <Rich html={enterprise.who} />
                  </p>
                </div>
                <div className="pe-price">
                  <p className="amt">
                    <Rich html={money(locale, enterprise.id, enterprise.from)} />
                  </p>
                  <p className="per">
                    {page.per}
                    {" · "}
                    <Rich html={page.usd(PLAN_PRICE[enterprise.id].usd)} />
                    {enterprise.from ? "+" : ""}
                  </p>
                </div>
                <ul>
                  {enterprise.features.map((feature) => (
                    <li key={feature}>
                      <Check />
                      <span>
                        <Rich html={stripSoon(feature)} />
                      </span>
                    </li>
                  ))}
                </ul>
                {cta(enterprise, "btn btn-dark")}
              </Reveal>
            ) : null}
          </Container>
        </Section>

        <FactGrid id="included-h" kicker={locale === "ar" ? "مشمول" : "Included"} title={page.includedH} lede={stripSoon(page.includedLede)} items={page.included.map(stripSoon)} cols={3} />

        <Section className="pricing-block" labelledBy="before-h">
          <Container>
            <SectionHeader
              id="before-h"
              kicker={locale === "ar" ? "قبل الاشتراك" : "Before you subscribe"}
              title={locale === "ar" ? "التجربة ورسوم Meta والإعداد" : "Trial, Meta fees and setup"}
            />
            <ul className="icon-row">
              <li>
                <Clock />
                <h3>
                  <Rich html={page.trialH} />
                </h3>
                <p>
                  <Rich html={page.trialLede} />
                </p>
              </li>
              <li>
                <WhatsApp />
                <h3>{page.metaH}</h3>
                <p>
                  <Rich html={stripSoon(page.meta[0] ?? "")} />
                </p>
              </li>
              <li>
                <Bolt />
                <h3>{page.setupH}</h3>
                <p>
                  <Rich html={page.setupLede} />
                </p>
              </li>
            </ul>
            <details className="price-details">
              <summary>{locale === "ar" ? "التفاصيل" : "Details"}</summary>
              <div className="price-details-body">
                {page.trial.map(stripSoon).map((item) => (
                  <p key={item}>
                    <Rich html={item} />
                  </p>
                ))}
                <p>{trialCapNote(locale)}</p>
                {page.meta.slice(1).map(stripSoon).map((item) => (
                  <p key={item}>
                    <Rich html={item} />
                  </p>
                ))}
                <p>
                  <a href={META_PRICING_URL} rel="noopener noreferrer">
                    <Rich html={page.metaLink} />
                  </a>
                </p>
                {page.setup.map(stripSoon).map((item) => (
                  <p key={item}>
                    <Rich html={item} />
                  </p>
                ))}
              </div>
            </details>
          </Container>
        </Section>

        <Section className="pricing-block" labelledBy="annual-h">
          <Container>
            <SectionHeader
              id="annual-h"
              kicker={locale === "ar" ? "الفوترة" : "Billing"}
              title={locale === "ar" ? "الدفع السنوي والمحادثات الإضافية" : "Annual billing and extra conversations"}
            />
            <div className="split deal-split">
              <article className="card fact-card deal-card">
                <p className="deal-figure tnum">
                  <bdi>{siteNumbers.annual.receiveMonths}</bdi>
                  <span>{locale === "ar" ? "مقابل" : "for"}</span>
                  <bdi>{siteNumbers.annual.payMonths}</bdi>
                </p>
                <p>
                  <Rich html={annualParts[1] ?? annualParts[0] ?? page.annual} />
                </p>
              </article>
              <article className="card fact-card deal-card">
                <p className="deal-figure tnum">
                  <bdi dir="ltr">{`AED ${siteNumbers.overage.aed} / ${siteNumbers.overage.per}`}</bdi>
                </p>
                <p>
                  <Rich html={overParts[0] ?? page.overage} />
                </p>
              </article>
            </div>
            <p className="fine deal-note">
              {overageNote(locale)} {trialUsageNote(locale)}
            </p>
          </Container>
        </Section>

        <Section className="pricing-block" labelledBy="guarantee-h">
          <Container>
            <SectionHeader id="guarantee-h" kicker={locale === "ar" ? "زمن الرد" : "Reply time"} title={page.guaranteeH} />
            <Reveal className="guarantee is-framed">
              <div className="badge">
                <b className="ltr">{siteNumbers.sla}</b>
                <small>{locale === "ar" ? "ضمان" : "guarantee"}</small>
              </div>
              <div>
                <p>
                  <Rich html={page.guarantee} />
                </p>
                <p>
                  <AppLink href={legalHref(locale, site.refundUrl)}>{locale === "ar" ? "سياسة الاسترداد" : "Refund policy"}</AppLink>
                </p>
              </div>
            </Reveal>
          </Container>
        </Section>

        <Section className="pricing-block" id="founding" labelledBy="founding-h">
          <Container>
            <SectionHeader id="founding-h" kicker={locale === "ar" ? "التأسيس" : "Founding"} title={page.foundingH} />
            <article className="card founding-card">
              <ul className="founding-stats">
                <li>
                  <b className="tnum">
                    <bdi>{siteNumbers.foundingTrialDays}</bdi>
                  </b>
                  <span>{locale === "ar" ? "يوماً" : "days"}</span>
                </li>
                <li>
                  <b className="word">{locale === "ar" ? "دون بطاقة" : "No card"}</b>
                  <span>{locale === "ar" ? "لسبّاق" : "for Sabbaq"}</span>
                </li>
                <li>
                  <b className="word">
                    {locale === "ar" ? "أول" : "First"} <bdi className="tnum">{siteNumbers.founding.total}</bdi>
                  </b>
                  <span>{locale === "ar" ? "وكالات" : "brokerages"}</span>
                </li>
              </ul>
              <p>{slot(locale, "pricing.d1.f.ask")}</p>
              <details className="price-details">
                <summary>{locale === "ar" ? "التفاصيل" : "Details"}</summary>
                <div className="price-details-body">
                  <p>
                    <Rich html={slot(locale, "pricing.d1.f.body")} />
                  </p>
                </div>
              </details>
            </article>
          </Container>
        </Section>

        {compare.length ? (
          <Section className="pricing-block" labelledBy="compare-h">
            <Container>
              <SectionHeader id="compare-h" kicker={locale === "ar" ? "الباقات" : "Plans"} title={slot(locale, "pricing.d1.cmp.h")} />
              <div className="cmp-scroll">
                <p className="cmp-hint">{locale === "ar" ? "مرّروا ←" : "scroll →"}</p>
              <table className="cmp">
                <thead>
                  <tr>
                    <th>
                      <span className="sr">{slot(locale, "pricing.d1.cmp.h")}</span>
                    </th>
                    {page.plans.map((plan) => (
                      <th key={plan.id}>{plan.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th>{slot(locale, "pricing.d1.cmp.r3")}</th>
                    <td>{agents5}</td>
                    <td>{agents20}</td>
                    <td>{unlimited}</td>
                    <td>{unlimited}</td>
                  </tr>
                  <tr>
                    <th>{slot(locale, "pricing.d1.cmp.r2")}</th>
                    <td className="tnum">{siteNumbers.plans.starter.numbers}</td>
                    <td className="tnum">{siteNumbers.plans.growth.numbers}</td>
                    <td className="tnum">{siteNumbers.plans.scale.numbers}</td>
                    <td>{numbers10}</td>
                  </tr>
                  <tr>
                    <th>{slot(locale, "pricing.d1.cmp.r1")}</th>
                    <td className="tnum">{aed(siteNumbers.plans.starter.conversations)}</td>
                    <td className="tnum">{aed(siteNumbers.plans.growth.conversations)}</td>
                    <td className="tnum">{aed(siteNumbers.plans.scale.conversations ?? 0)}</td>
                    <td>{agreedTok}</td>
                  </tr>
                  <tr>
                    <th>{slot(locale, "pricing.d1.cmp.r4")}</th>
                    <td><Check /></td>
                    <td><Check /></td>
                    <td><Check /></td>
                    <td>{customTok}</td>
                  </tr>
                  <tr>
                    <th>{slot(locale, "pricing.d1.cmp.r5")}</th>
                    <td colSpan={4}>{crmTok}</td>
                  </tr>
                  <tr>
                    <th>{slot(locale, "pricing.d1.cmp.r6")}</th>
                    <td colSpan={4}>{extraTok}</td>
                  </tr>
                  <tr>
                    <th>{slot(locale, "pricing.d1.cmp.r7")}</th>
                    <td colSpan={4}>{setupTok}</td>
                  </tr>
                </tbody>
              </table>
              </div>
            </Container>
          </Section>
        ) : null}

        <Section className="pricing-block" labelledBy="faq-h">
          <Container>
            <SectionHeader id="faq-h" kicker={locale === "ar" ? "أسئلة" : "Questions"} title={page.faqH} />
            <FaqList items={faqs} />
          </Container>
        </Section>

        <Section className="cta" labelledBy="pricing-cta">
          <Container>
          <Reveal>
            <span className="kick on-dark">{locale === "ar" ? "ابدأوا" : "Start"}</span>
            <h2 className="h2" id="pricing-cta">
              <Rich html={page.ctaH} />
            </h2>
            <p className="lede">
              <Rich html={page.ctaSub} />
            </p>
            <div className="ctas">
              <TrackedLink className="btn btn-primary" href={trialHref} event="cta_pricing_trial" eventParams={{ section: "band", locale }}>
                <span className="btn-copy">
                  <Rich html={page.trialCta} />
                </span>
                <span className="ic-nest">
                  <Arrow />
                </span>
              </TrackedLink>
              <TrackedLink
                className="btn btn-ghost-dark"
                href={demoHref}
                event="cta_pricing_demo"
                eventParams={{ section: "band", locale }}
                {...(demoExternal ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              >
                <span className="btn-copy">
                  <Rich html={page.demoCta} />
                </span>
              </TrackedLink>
            </div>
          </Reveal>
          </Container>
        </Section>
      </main>
    </Shell>
  );
}

function FactGrid({
  id,
  kicker,
  title,
  lede,
  items,
  note,
  cols = 2,
}: {
  id: string;
  kicker?: string;
  title: string;
  lede?: string;
  items: string[];
  note?: string;
  cols?: 2 | 3;
}) {
  return (
    <Section className="pricing-block" labelledBy={id}>
      <Container>
        <SectionHeader id={id} kicker={kicker} title={<Rich html={title} />} lede={lede ? <Rich html={lede} /> : undefined} />
        <ul className={cols === 3 ? "fact-grid cols-3" : "fact-grid"}>
          {items.map((item) => (
            <li key={item}>
              <Check />
              <span>
                <Rich html={item} />
              </span>
            </li>
          ))}
        </ul>
        {note ? <p className="fine">{note}</p> : null}
      </Container>
    </Section>
  );
}
