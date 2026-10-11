"use client";

import { useState } from "react";
import { TrackedLink } from "./TrackedLink";
import { signupHref, type Locale } from "@/lib/config";
import { slot } from "@/lib/deck";
import { aed, planLimitLines, planTeamLine, siteNumbers, usdFromAed } from "../../../../content/site/site-numbers";

const PLANS = ["starter", "growth", "scale", "enterprise"] as const;

export function PricingBoard({ locale, foundingOpen }: { locale: Locale; foundingOpen: boolean }) {
  const [annual, setAnnual] = useState(false);
  return (
    <div>
      <div className="seg" role="group" aria-label={locale === "ar" ? "مدة الفوترة" : "Billing period"}>
        <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)}>
          {slot(locale, "pricing.d1.toggle.m")}
        </button>
        <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)}>
          {slot(locale, "pricing.d1.toggle.y")}
        </button>
      </div>
      <div className="plans">
        {PLANS.map((id) => {
          const amount = siteNumbers.plans[id].price;
          const shown = annual ? amount * siteNumbers.annual.payMonths : amount;
          const name = slot(locale, id === "enterprise" ? "pricing.d1.ent.name" : `pricing.d1.${id}.name`);
          return (
            <article key={id} className={id === "growth" ? "plan is-main" : "plan"} id={id === "enterprise" ? "founding" : undefined}>
              <p className="plan-flag">{id === "growth" ? slot(locale, "home.s11.popular") : planTeamLine(locale, id)}</p>
              <h3>{name}</h3>
              <p className="price">
                {id === "enterprise" ? (locale === "ar" ? "من " : "From ") : null}
                <bdi className="ltr">AED {aed(shown)}</bdi>
                <span>{annual ? (locale === "ar" ? "/سنة" : "/yr") : locale === "ar" ? "/شهر" : "/mo"}</span>
              </p>
              <p className="fine ltr">{annual ? `about $${usdFromAed(shown)}` : `about $${usdFromAed(amount)}`}</p>
              <ul>
                {planLimitLines(locale, id).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <TrackedLink
                className={id === "enterprise" ? "btn btn-ghost" : "btn btn-forest"}
                href={id === "enterprise" ? `/${locale}/book` : signupHref(locale, undefined, { plan: id })}
                event={id === "enterprise" ? "cta_book_demo" : "cta_start_trial"}
                eventParams={{ section: "pricing-page", locale }}
              >
                {id === "enterprise" ? slot(locale, "pricing.d1.ent.cta") : slot(locale, "pricing.d1.card.cta")}
              </TrackedLink>
            </article>
          );
        })}
      </div>
      {foundingOpen ? <p className="fine" id="founding-note">{slot(locale, "home.s01.bar")}</p> : null}
    </div>
  );
}
