import { Check } from "./Icons";
import { JsonLd } from "./JsonLd";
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
  return (
    <Shell locale={locale} copy={copy} suffix="/pricing" navBand>
      <JsonLd graph={pricingGraph(site.siteUrl, locale)} />
      <main id="content" className="pricing">
        <header className="sec pricing-top">
          <div className="wrap">
            <nav className="crumbs" aria-label={locale === "ar" ? "مسار الصفحة" : "Breadcrumb"}>
              <a href={`/${locale}`}>{page.home}</a>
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

        <section className="sec" aria-labelledby="pricing-h">
          <div className="wrap">
            <div className="plan-grid">
              {page.plans.map((plan) => {
                const price = PLAN_PRICE[plan.id];
                const href = plan.cta === "demo" ? demoHref : trialHref;
                const event = plan.cta === "demo" ? "cta_pricing_demo" : "cta_pricing_trial";
                return (
                  <article key={plan.id} className={plan.id === "growth" ? "plan is-popular" : "plan"}>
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
                    <TrackedLink
                      className="btn btn-primary"
                      href={href}
                      event={event}
                      eventParams={{ section: "plan", locale, plan: plan.id }}
                      {...(plan.cta === "demo" && demoExternal ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    >
                      <Rich html={plan.cta === "demo" ? page.demoCta : page.trialCta} />
                    </TrackedLink>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className="sec pricing-block" aria-labelledby="included-h">
          <div className="wrap incl">
            <h2 id="included-h">{page.includedH}</h2>
            <p className="lede">
              <Rich html={page.includedLede} />
            </p>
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
          </div>
        </section>

        <Section id="trial-h" title={page.trialH} lede={page.trialLede} items={page.trial} />
        <section className="sec pricing-block" aria-labelledby="meta-h">
          <div className="wrap narrow">
            <h2 id="meta-h">{page.metaH}</h2>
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
          </div>
        </section>
        <Section id="setup-h" title={page.setupH} lede={page.setupLede} items={page.setup} />

        <section className="sec pricing-block" aria-labelledby="annual-h">
          <div className="wrap split">
            <div>
              <h2 id="annual-h">{page.annualH}</h2>
              <p>
                <Rich html={page.annual} />
              </p>
            </div>
            <div>
              <h2 id="overage-h">{page.overageH}</h2>
              <p>
                <Rich html={page.overage} />
              </p>
            </div>
          </div>
        </section>

        <section className="sec pricing-block" aria-labelledby="guarantee-h">
          <div className="wrap">
            <div className="guarantee">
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
                  <a href={legalHref(locale, site.refundUrl)}>{locale === "ar" ? "سياسة الاسترداد" : "Refund policy"}</a>
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="sec pricing-block" aria-labelledby="founding-h">
          <div className="wrap narrow">
            <h2 id="founding-h">{page.foundingH}</h2>
            <p>
              <Rich html={page.founding} />
            </p>
          </div>
        </section>

        <section className="sec pricing-block" aria-labelledby="faq-h">
          <div className="wrap narrow">
            <h2 id="faq-h">{page.faqH}</h2>
            <div className="faq-list">
              {page.faq.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>
                    <Rich html={item.a} />
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="sec cta" aria-labelledby="pricing-cta">
          <div className="wrap">
            <h2 className="h2" id="pricing-cta">
              <Rich html={page.ctaH} />
            </h2>
            <p className="lede">
              <Rich html={page.ctaSub} />
            </p>
            <div className="ctas">
              <TrackedLink className="btn btn-primary" href={trialHref} event="cta_pricing_trial" eventParams={{ section: "band", locale }}>
                <Rich html={page.trialCta} />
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
          </div>
        </section>
      </main>
    </Shell>
  );
}

function Section({ id, title, lede, items }: { id: string; title: string; lede: string; items: string[] }) {
  return (
    <section className="sec pricing-block" aria-labelledby={id}>
      <div className="wrap narrow">
        <h2 id={id}>
          <Rich html={title} />
        </h2>
        <p className="lede">
          <Rich html={lede} />
        </p>
        <ul className="pricing-points">
          {items.map((item) => (
            <li key={item}>
              <Rich html={item} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
