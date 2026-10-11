import { AppLink } from "./AppLink";
import { Rich } from "./Rich";
import { BillingToggle } from "./BillingToggle";
import { FoundingBar } from "./FoundingBar";
import { JsonLd } from "./JsonLd";
import { Shell } from "./Shell";
import { TrackedLink } from "./TrackedLink";
import { getCopy } from "@/lib/copy";
import { signupHref, site, type Locale } from "@/lib/config";
import { pricingFaqs, slot, slotList } from "@/lib/deck";
import type { FoundingState } from "@/lib/founding";
import { META_PRICING_URL } from "@/lib/plans";
import { pricingGraph } from "@/lib/seo";
import { aed, foundingBar, foundingPlaces, overageNote, planLimitLines, planTeamLine, siteNumbers, trialCapNote, trialUsageNote, usdFromAed } from "@/lib/site-numbers";

const PLANS = ["starter", "growth", "scale", "enterprise"] as const;

const quiet: FoundingState = { open: true, spotsLeft: null, total: siteNumbers.founding.total };

function planSlot(id: (typeof PLANS)[number], leaf: string): string {
  return id === "enterprise" ? `pricing.d1.ent.${leaf}` : `pricing.d1.${id}.${leaf}`;
}

export function Pricing({ locale, founding = quiet }: { locale: Locale; founding?: FoundingState }) {
  const copy = getCopy(locale);
  const href = (path: string) => `/${locale}${path}`;
  const faqs = pricingFaqs(locale);
  const vals = slotList(locale, "pricing.d1.cmp.vals");
  const [free, , , unlimited, , custom, agreed, crm] = vals;
  const chip = founding.open && founding.spotsLeft != null ? foundingPlaces(locale, founding.spotsLeft) : null;
  const rows: { label: string; cells: string[] }[] = [
    {
      label: slot(locale, "pricing.d1.cmp.r1"),
      cells: PLANS.map((id) => {
        const cap = siteNumbers.plans[id].conversations;
        if (cap == null) return custom || agreed;
        return aed(cap);
      }),
    },
    {
      label: slot(locale, "pricing.d1.cmp.r2"),
      cells: PLANS.map((id) => {
        const count = siteNumbers.plans[id].numbers;
        if (id === "enterprise") return locale === "ar" ? `حتى ${count}` : `Up to ${count}`;
        return String(count);
      }),
    },
    {
      label: slot(locale, "pricing.d1.cmp.r3"),
      cells: PLANS.map((id) => {
        const agents = siteNumbers.plans[id].agents;
        if (agents == null) return unlimited;
        return locale === "ar" ? `حتى ${agents}` : `Up to ${agents}`;
      }),
    },
    { label: slot(locale, "pricing.d1.cmp.r4"), cells: PLANS.map(() => slot(locale, "pricing.d1.included.h")) },
    { label: slot(locale, "pricing.d1.cmp.r5"), cells: PLANS.map(() => crm) },
    {
      label: slot(locale, "pricing.d1.cmp.r6"),
      cells: PLANS.map((id) => {
        if (id === "enterprise") return agreed;
        return locale === "ar" ? `${siteNumbers.overage.aed} درهماً لكل ${siteNumbers.overage.per}` : `AED ${siteNumbers.overage.aed} per ${siteNumbers.overage.per}`;
      }),
    },
    { label: slot(locale, "pricing.d1.cmp.r7"), cells: PLANS.map(() => free) },
  ];
  return (
    <Shell
      locale={locale}
      copy={copy}
      suffix="/pricing"
      sticky
      banner={
        founding.open ? (
          <FoundingBar
            bar={foundingBar(locale)}
            chip={chip}
            linkLabel={slot(locale, "home.s01.link")}
            href="#founding"
            closeLabel={slot(locale, "home.s01.close")}
          />
        ) : null
      }
    >
      <JsonLd graph={pricingGraph(site.siteUrl, locale)} />
      <main id="content" className="pricing revamp">
        <section className="sec pricing-top">
          <div className="wrap">
            <nav className="crumbs" aria-label={locale === "ar" ? "مسار التنقل" : "Breadcrumb"}>
              <AppLink href={href("")}>Sabbaq</AppLink>
              <span aria-hidden="true"> · </span>
              <span>{slot(locale, "home.s02.nav.pricing")}</span>
            </nav>
            <h1>{slot(locale, "pricing.d1.h1")}</h1>
            <p className="lede">{slot(locale, "pricing.d1.sub")}</p>
            <p className="fine">{slot(locale, "pricing.d1.vat")}</p>
            <BillingToggle monthly={slot(locale, "pricing.d1.toggle.m")} annual={slot(locale, "pricing.d1.toggle.y")}>
              <div className="plan-tease">
                {PLANS.map((id) => {
                  const amount = siteNumbers.plans[id].price;
                  const yearly = amount * siteNumbers.annual.payMonths;
                  const cta = id === "enterprise" ? slot(locale, "pricing.d1.ent.cta") : slot(locale, "pricing.d1.card.cta");
                  const ctaHref = id === "enterprise" ? href("/book") : signupHref(locale, undefined, { plan: id, src: "pricing-card" });
                  return (
                    <article key={id} className={id === "growth" ? "is-popular" : undefined}>
                      <span className="pop">{id === "growth" ? slot(locale, "home.s11.popular") : ""}</span>
                      <strong>{slot(locale, planSlot(id, "name"))}</strong>
                      <p>{planTeamLine(locale, id)}</p>
                      <p className="price-m tnum">
                        {id === "enterprise" ? (locale === "ar" ? "ابتداءً من " : "From ") : ""}
                        {slot(locale, "pricing.d1.price.m", { price: aed(amount), usd: usdFromAed(amount) })}
                      </p>
                      <p className="price-y tnum">
                        {slot(locale, "pricing.d1.price.y", {
                          price: aed(amount),
                          "price×10": aed(yearly),
                          usd: usdFromAed(yearly),
                        })}
                      </p>
                      <ul>
                        {[...planLimitLines(locale, id), slotList(locale, planSlot(id, "f")).at(-1) ?? ""].filter(Boolean).map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                      <TrackedLink className="btn btn-primary" href={ctaHref} event={id === "enterprise" ? "cta_book_demo" : "cta_start_trial"} eventParams={{ section: "pricing", locale, plan: id }}>
                        {cta}
                      </TrackedLink>
                    </article>
                  );
                })}
              </div>
            </BillingToggle>
            <p className="fine">{slot(locale, "pricing.d1.annual.note")}</p>
            <p className="fine">{slot(locale, "pricing.d1.annual.terms")}</p>
            <p className="fine">{slot(locale, "pricing.d1.f.invoice")}</p>
          </div>
        </section>

        <section className="sec">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "pricing.d1.included.h")}</h2>
            <ul className="points">
              {slotList(locale, "pricing.d1.included").map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </section>

        <section className="sec">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "pricing.d1.cmp.h")}</h2>
            <div className="cmp-wrap">
              <table className="cmp">
                <thead>
                  <tr>
                    <th scope="col">{slot(locale, "pricing.d1.cmp.h")}</th>
                    {PLANS.map((id) => (
                      <th key={id} scope="col">
                        {slot(locale, planSlot(id, "name"))}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      {row.cells.map((cell, index) => (
                        <td key={`${row.label}-${index}`} className="tnum">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="sec" id="trial">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "pricing.d1.t.h")}</h2>
            <p className="lede">{slot(locale, "pricing.d1.t.body")}</p>
            <ol className="timeline">
              {[1, 2, 3, 4].map((n) => (
                <li key={n}>{slot(locale, `pricing.d1.t.s${n}`)}</li>
              ))}
            </ol>
            <p className="fine">{trialCapNote(locale)}</p>
            <p className="fine">{slot(locale, "pricing.d1.t.foot")}</p>
          </div>
        </section>

        <section className="sec">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "pricing.d1.m.h")}</h2>
            <p className="lede">{slot(locale, "pricing.d1.m.body")}</p>
            <p className="fine">{slot(locale, "pricing.d1.m.note")}</p>
            <p className="fine">
              <a href={META_PRICING_URL}>{slot(locale, "pricing.d1.m.src")}</a>
            </p>
          </div>
        </section>

        <section className="sec">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "pricing.d1.x.h")}</h2>
            <p className="lede">{slot(locale, "pricing.d1.x.setup")}</p>
            <p className="lede">{slot(locale, "pricing.d1.x.crm")}</p>
            <p className="lede">{overageNote(locale)}</p>
            <p className="lede">{trialUsageNote(locale)}</p>
          </div>
        </section>

        <section className="sec">
          <div className="wrap">
            <article className="guarantee">
              <bdi className="sla-badge tnum">{slot(locale, "home.s04.g.badge")}</bdi>
              <h2>{slot(locale, "home.s04.g.title")}</h2>
              <p>{slot(locale, "home.s04.g.body")}</p>
              <p>{slot(locale, "pricing.d1.g.annual")}</p>
              <p>
                <AppLink href={href("/guarantee")}>{slot(locale, "home.s04.g.page")}</AppLink>
                {" · "}
                <AppLink href={href("/refund#guarantee")}>{slot(locale, "home.s04.g.terms")}</AppLink>
              </p>
            </article>
          </div>
        </section>

        {founding.open ? (
          <section className="sec" id="founding">
            <div className="wrap offer">
              <h2 className="h2">{slot(locale, "pricing.d1.f.h")}</h2>
              {chip ? <p className="tnum">{chip}</p> : null}
              <p className="lede">{slot(locale, "pricing.d1.f.body")}</p>
              <p>{slot(locale, "pricing.d1.f.ask")}</p>
              <p className="fine">{slot(locale, "pricing.d1.f.foot")}</p>
              <p className="fine">{slot(locale, "pricing.d1.f.invoice")}</p>
              <TrackedLink className="btn btn-primary" href={signupHref(locale, undefined, { offer: "founding", src: "pricing-founding" })} event="cta_start_trial" eventParams={{ section: "founding", locale }}>
                {slot(locale, "pricing.d1.f.cta")}
              </TrackedLink>
            </div>
          </section>
        ) : null}

        <section className="sec" id="faq">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "pricing.d1.faq.h")}</h2>
            <div className="faq">
              {faqs.map((item) => (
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

        <section className="sec closing">
          <div className="wrap">
            <h2 className="h2">{slot(locale, "pricing.d1.close.h")}</h2>
            <p className="lede">{slot(locale, "pricing.d1.close.body")}</p>
            <div className="hero-actions">
              <TrackedLink className="btn btn-primary" href={signupHref(locale, undefined, { src: "pricing-close" })} event="cta_start_trial" eventParams={{ section: "pricing-close", locale }}>
                {slot(locale, "pricing.d1.card.cta")}
              </TrackedLink>
              <TrackedLink className="btn btn-ghost-dark" href={href("/book")} event="cta_book_demo" eventParams={{ section: "pricing-close", locale }}>
                {slot(locale, "pricing.d1.ent.cta")}
              </TrackedLink>
            </div>
          </div>
        </section>
      </main>
    </Shell>
  );
}
