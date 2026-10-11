import { AppLink } from "./AppLink";
import { Arrow, Check } from "./Icons";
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
        <Rich html={plan.cta === "demo" ? page.demoCta : page.trialCta} />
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

        <FactGrid id="included-h" title={page.includedH} lede={stripSoon(page.includedLede)} items={page.included.map(stripSoon)} cols={3} />

        <FactGrid id="trial-h" title={page.trialH} lede={page.trialLede} items={page.trial.map(stripSoon)} note={trialCapNote(locale)} />

        <Section className="pricing-block" labelledBy="meta-h">
          <Container>
            <SectionHeader id="meta-h" title={page.metaH} />
            <ul className="fact-grid">
              {page.meta.map((paragraph) => (
                <li key={paragraph}>
                  <Check />
                  <span>
                    <Rich html={stripSoon(paragraph)} />
                  </span>
                </li>
              ))}
            </ul>
            <p className="fine">
              <a href={META_PRICING_URL} rel="noopener noreferrer">
                <Rich html={page.metaLink} />
              </a>
            </p>
          </Container>
        </Section>

        <FactGrid id="setup-h" title={page.setupH} lede={page.setupLede} items={page.setup.map(stripSoon)} />

        <Section className="pricing-block" labelledBy="annual-h">
          <Container>
            <div className="split">
              <article className="card fact-card">
                <p className="stat-num tnum">
                  <bdi>{siteNumbers.annual.payMonths}</bdi>
                  <span aria-hidden="true">→</span>
                  <bdi>{siteNumbers.annual.receiveMonths}</bdi>
                </p>
                <h2 id="annual-h">{page.annualH}</h2>
                <p>
                  <Rich html={annualParts[0] ?? ""} />
                </p>
                {annualParts.length > 1 ? (
                  <p className="fine">
                    <Rich html={annualParts.slice(1).join(" ")} />
                  </p>
                ) : null}
              </article>
              <article className="card fact-card">
                <p className="stat-num tnum">
                  <bdi>{locale === "ar" ? siteNumbers.overage.aed : `AED ${siteNumbers.overage.aed}`}</bdi>
                </p>
                <h2 id="overage-h">{page.overageH}</h2>
                <p>
                  <Rich html={overParts.length > 1 ? overParts.slice(1).join(" ") : (overParts[0] ?? "")} />
                </p>
                <p className="fine">{overageNote(locale)}</p>
                <p className="fine">{trialUsageNote(locale)}</p>
              </article>
            </div>
          </Container>
        </Section>

        <Section className="pricing-block" labelledBy="guarantee-h">
          <Container>
            <Reveal className="guarantee">
              <div className="badge">
                <b className="ltr">5:00</b>
                <small>{locale === "ar" ? "ضمان" : "guarantee"}</small>
              </div>
              <div>
                <h2 id="guarantee-h">{page.guaranteeH}</h2>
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
            <SectionHeader id="founding-h" title={page.foundingH} />
            <article className="card fact-card">
              <p>
                <Rich html={slot(locale, "pricing.d1.f.body")} />
              </p>
              <p>
                <Rich html={slot(locale, "pricing.d1.f.ask")} />
              </p>
            </article>
            {compare.length ? (
              <table className="cmp">
                <thead>
                  <tr>
                    <th>{slot(locale, "pricing.d1.cmp.h")}</th>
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
            ) : null}
          </Container>
        </Section>

        <Section className="pricing-block" labelledBy="faq-h">
          <Container>
            <SectionHeader id="faq-h" title={page.faqH} />
            <FaqList items={faqs} />
          </Container>
        </Section>

        <Section className="cta" labelledBy="pricing-cta">
          <Container>
          <Reveal>
            <h2 className="h2" id="pricing-cta">
              <Rich html={page.ctaH} />
            </h2>
            <p className="lede">
              <Rich html={page.ctaSub} />
            </p>
            <div className="ctas">
              <TrackedLink className="btn btn-primary" href={trialHref} event="cta_pricing_trial" eventParams={{ section: "band", locale }}>
                <Rich html={page.trialCta} />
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
                <Rich html={page.demoCta} />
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
  title,
  lede,
  items,
  note,
  cols = 2,
}: {
  id: string;
  title: string;
  lede?: string;
  items: string[];
  note?: string;
  cols?: 2 | 3;
}) {
  return (
    <Section className="pricing-block" labelledBy={id}>
      <Container>
        <SectionHeader id={id} title={<Rich html={title} />} lede={lede ? <Rich html={lede} /> : undefined} />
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
