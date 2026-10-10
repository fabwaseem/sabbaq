import { AppLink } from "./AppLink";
import { Arrow, Check } from "./Icons";
import { FaqList } from "./FaqList";
import { JsonLd } from "./JsonLd";
import { Reveal } from "./Reveal";
import { Rich } from "./Rich";
import { Shell } from "./Shell";
import { TrackedLink } from "./TrackedLink";
import { getCopy } from "@/lib/copy";
import { legalHref, signupHref, site, type Locale } from "@/lib/config";
import { META_PRICING_URL, PLAN_PRICE, pricingCopy, type PricingPlan } from "@/lib/plans";
import { pricingGraph } from "@/lib/seo";

function money(locale: Locale, id: PricingPlan["id"], from: boolean): string {
  const price = PLAN_PRICE[id].display;
  if (locale === "ar") {
    const amount = `<bdi dir="ltr">${price}</bdi>`;
    return from ? `ابتداءً من ${amount} درهماً` : `${amount} درهماً`;
  }
  return from ? `From AED ${price}` : `AED ${price}`;
}

export function Pricing({ locale }: { locale: Locale }) {
  const page = pricingCopy(locale);
  const copy = getCopy(locale);
  const booking = site.bookingUrl;
  const trialHref = signupHref(locale);
  const demoHref = booking ?? `/${locale}#request`;
  const demoExternal = Boolean(booking);
  const plans = page.plans.filter((plan) => plan.id !== "enterprise");
  const enterprise = page.plans.find((plan) => plan.id === "enterprise");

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
    <Shell locale={locale} copy={copy} suffix="/pricing">
      <JsonLd graph={pricingGraph(site.siteUrl, locale)} />
      <main id="content" className="pricing">
        <header className="sec pricing-top">
          <div className="wrap">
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
              <Rich html={page.currency} />
            </p>
          </div>
        </header>

        <section className="sec plans" aria-labelledby="pricing-h">
          <div className="wrap">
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
                            <Rich html={feature} />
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
                        <Rich html={feature} />
                      </span>
                    </li>
                  ))}
                </ul>
                {cta(enterprise, "btn btn-dark")}
              </Reveal>
            ) : null}
          </div>
        </section>

        <section className="sec pricing-block" aria-labelledby="included-h">
          <div className="wrap">
            <Reveal className="incl card">
              <div className="incl-head">
                <h2 id="included-h">{page.includedH}</h2>
                <p className="lede">
                  <Rich html={page.includedLede} />
                </p>
              </div>
              <ul>
                {page.included.map((item) => (
                  <li key={item}>
                    <Check />
                    <span>
                      <Rich html={item} />
                    </span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
        </section>

        <Section id="trial-h" title={page.trialH} lede={page.trialLede} items={page.trial} />

        <section className="sec pricing-block" aria-labelledby="meta-h">
          <div className="wrap pb-grid">
            <Reveal className="pb-head">
              <h2 id="meta-h">{page.metaH}</h2>
            </Reveal>
            <Reveal className="pb-body" delay={100}>
              {page.meta.map((paragraph) => (
                <p key={paragraph}>
                  <Rich html={paragraph} />
                </p>
              ))}
              <p>
                <a href={META_PRICING_URL} rel="noopener noreferrer">
                  <Rich html={page.metaLink} />
                </a>
              </p>
            </Reveal>
          </div>
        </section>

        <Section id="setup-h" title={page.setupH} lede={page.setupLede} items={page.setup} />

        <section className="sec pricing-block" aria-labelledby="annual-h">
          <div className="wrap split">
            <Reveal>
              <h2 id="annual-h">{page.annualH}</h2>
              <p>
                <Rich html={page.annual} />
              </p>
            </Reveal>
            <Reveal delay={100}>
              <h2 id="overage-h">{page.overageH}</h2>
              <p>
                <Rich html={page.overage} />
              </p>
            </Reveal>
          </div>
        </section>

        <section className="sec pricing-block" aria-labelledby="guarantee-h">
          <div className="wrap">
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
          </div>
        </section>

        <section className="sec pricing-block" aria-labelledby="founding-h">
          <div className="wrap pb-grid">
            <Reveal className="pb-head">
              <h2 id="founding-h">{page.foundingH}</h2>
            </Reveal>
            <Reveal className="pb-body" delay={100}>
              <p>
                <Rich html={page.founding} />
              </p>
            </Reveal>
          </div>
        </section>

        <section className="sec pricing-block" aria-labelledby="faq-h">
          <div className="wrap pb-grid">
            <Reveal className="pb-head">
              <h2 id="faq-h">{page.faqH}</h2>
            </Reveal>
            <Reveal className="pb-body" delay={100}>
              <FaqList items={page.faq} />
            </Reveal>
          </div>
        </section>

        <section className="sec cta" aria-labelledby="pricing-cta">
          <Reveal className="wrap">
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
        </section>
      </main>
    </Shell>
  );
}

function Section({ id, title, lede, items }: { id: string; title: string; lede: string; items: string[] }) {
  return (
    <section className="sec pricing-block" aria-labelledby={id}>
      <div className="wrap pb-grid">
        <Reveal className="pb-head">
          <h2 id={id}>
            <Rich html={title} />
          </h2>
          <p className="lede">
            <Rich html={lede} />
          </p>
        </Reveal>
        <Reveal className="pb-body" delay={100}>
          <ul className="pricing-points">
            {items.map((item) => (
              <li key={item}>
                <Rich html={item} />
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
