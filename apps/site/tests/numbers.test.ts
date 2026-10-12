import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Home } from "@/components/home/Home";
import { Pricing } from "@/components/home/Pricing";
import { slot } from "@/lib/deck";
import { llmsText } from "@/lib/llms";
import {
  applySiteNumbers,
  backupLine,
  foundingBar,
  foundingPlaces,
  guaranteeSentence,
  hostingLine,
  overageNote,
  planLimitLines,
  planTeaserLine,
  siteNumbers,
  trialCapNote,
  trialUsageNote,
  type SiteNumbers,
} from "@/lib/site-numbers";

describe("site numbers", () => {
  it("reproduces the deck at the default config and rewrites a changed price", () => {
    expect(applySiteNumbers("from AED 790/month")).toBe("from AED 790/month");
    expect(applySiteNumbers("Agent SLA 4:12")).toBe("Agent SLA 4:12");
    expect(applySiteNumbers("alarm at 5:00")).toBe("alarm at 5:00");
    const changed = {
      ...siteNumbers,
      plans: { ...siteNumbers.plans, starter: { ...siteNumbers.plans.starter, price: 890 } },
      sla: "4:00",
    } as unknown as SiteNumbers;
    expect(applySiteNumbers("from AED 790/month and AED 790", changed)).toBe("from AED 890/month and AED 890");
    expect(applySiteNumbers("alarm at 5:00 and Agent SLA 4:12", changed)).toBe("alarm at 4:00 and Agent SLA 4:12");
    expect(slot("en", "home.s03.h1")).toBe("Stop losing leads to slow replies.");
    expect(slot("ar", "home.s03.h1")).toBe("لا تخسروا عميلاً بسبب ردٍّ متأخر.");
    expect(slot("en", "home.s03.mock.b5")).toContain("4:12");
    expect(slot("en", "home.s07.badge.soon")).toBe("");
  });

  it("holds the approved prices, caps, trial, founding, overage, SLA and guarantee", () => {
    expect(siteNumbers.plans.starter).toMatchObject({ price: 790, agents: 5, numbers: 1, conversations: 300 });
    expect(siteNumbers.plans.growth).toMatchObject({ price: 1490, agents: 20, numbers: 1, conversations: 1000 });
    expect(siteNumbers.plans.scale).toMatchObject({ price: 2990, agents: null, numbers: 3, conversations: 3000 });
    expect(siteNumbers.plans.enterprise).toMatchObject({ price: 4990, agents: null, numbers: 10, conversations: null });
    expect(siteNumbers.trial).toMatchObject({ agents: 5, numbers: 1, conversations: 100, soft: true });
    expect(siteNumbers.trialDays).toBe(7);
    expect(siteNumbers.foundingTrial).toMatchObject({ agents: null, numbers: 1, conversations: 100, soft: true });
    expect(siteNumbers.foundingTrialDays).toBe(30);
    expect(siteNumbers.founding.total).toBe(10);
    expect(siteNumbers.founding.endsLabel).toEqual({ en: "31 Dec 2026", ar: "31 ديسمبر 2026" });
    expect(siteNumbers.overage).toMatchObject({ aed: 50, per: 100, paidPlansOnly: true });
    expect(siteNumbers.usageEmailAtPercent).toEqual([80, 100]);
    expect(siteNumbers.trialUsageEmailAtPercent).toBe(100);
    expect(siteNumbers.slaMinutes).toBe(5);
    expect(siteNumbers.sla).toBe("5:00");
    expect(siteNumbers.annual).toEqual({ payMonths: 10, receiveMonths: 12 });
    expect(guaranteeSentence("en")).toBe("median first reply under 5 minutes in a calendar month, or that month's fee back");
    expect(guaranteeSentence("ar")).toContain("وسيط");
    expect(guaranteeSentence("ar")).not.toContain("متوسط");
    expect(backupLine("en")).toBe("Daily backups are encrypted and copied off-site to EU storage, retained for 30 days; restores are tested.");
    expect(`${backupLine("en")} ${backupLine("ar")} ${hostingLine("en", "knowledge")}`.toLowerCase()).not.toContain("encrypted at rest");
    expect(hostingLine("en", "primary")).toContain("Contabo");
    expect(hostingLine("en", "knowledge")).toContain("Cloudflare R2");
    expect(hostingLine("ar", "knowledge")).not.toContain("آسيا");
  });

  it("renders pricing and the home teaser from the same config in English and Arabic", () => {
    expect(planTeaserLine("en", "starter")).toBe("5 agents · 1 number · 300 conversations a month");
    expect(planTeaserLine("ar", "growth")).toBe("20 وكيلاً · رقم واحد · 1,000 محادثة شهرياً");
    expect(planTeaserLine("en", "scale")).toBe("Unlimited agents · 3 numbers · 3,000 a month");
    expect(planTeaserLine("ar", "enterprise")).toBe("وكلاء بلا حد · حتى 10 أرقام · حسب الاتفاق");
    expect(planLimitLines("en", "enterprise")).toEqual(["Up to 10 WhatsApp numbers", "Unlimited agents", "Conversation volume agreed with you"]);
    expect(trialCapNote("en")).toBe(
      "Small print: the trial includes 1 number and 100 conversations (a soft cap: replies continue) and up to 5 agents. The same on every plan.",
    );
    expect(trialCapNote("en")).not.toContain("Founding");
    expect(trialCapNote("ar")).toContain("5 وكلاء");
    expect(trialCapNote("ar")).toContain("100 محادثة");
    expect(trialCapNote("ar")).toContain("في كل باقة");
    expect(overageNote("en")).toContain("AED 50 per 100");
    expect(overageNote("en")).toContain("paid plans only");
    expect(overageNote("ar")).toContain("50 درهماً لكل 100");
    expect(trialUsageNote("en")).toContain("A trial is emailed once, at 100%");
    expect(trialUsageNote("en")).toContain("Paid plans are emailed at 80% and at 100%");
    expect(trialUsageNote("en")).not.toContain("at 80% and at 100% of those conversations");
    expect(trialUsageNote("ar")).toContain("رسالة واحدة عند 100%");
    expect(trialUsageNote("ar")).toContain("80% و100%");
    const shifted = { ...siteNumbers, trialUsageEmailAtPercent: 90, usageEmailAtPercent: [70, 100] } as unknown as SiteNumbers;
    expect(applySiteNumbers("A trial is emailed once, at 100%. Paid plans are emailed at 80% and at 100%.", shifted)).toBe(
      "A trial is emailed once, at 90%. Paid plans are emailed at 70% and at 100%.",
    );
    expect(applySiteNumbers("A trial emails the owner once, at 100%. Paid plans are emailed at 80% and at 100%.", shifted)).toBe(
      "A trial emails the owner once, at 90%. Paid plans are emailed at 70% and at 100%.",
    );
    expect(foundingBar("en")).toBe("30-day trial, card required, no charge*: first 10 brokerages or until 31 Dec 2026, whichever comes first");
    expect(foundingPlaces("ar", 3)).toBe("بقي 3 من 10");

    const en = renderToStaticMarkup(createElement(Pricing, { locale: "en" }));
    const ar = renderToStaticMarkup(createElement(Pricing, { locale: "ar" }));
    const home = renderToStaticMarkup(createElement(Home, { locale: "en" }));
    const homeAr = renderToStaticMarkup(createElement(Home, { locale: "ar" }));
    for (const amount of ["790", "1,490", "2,990", "4,990"]) {
      expect(en).toContain(amount);
      expect(ar).toContain(amount);
      expect(home).toContain(amount);
      expect(homeAr).toContain(amount);
    }
    expect(en).toContain(trialUsageNote("en"));
    expect(ar).toContain(trialUsageNote("ar"));
    expect(slot("en", "pricing.d1.faq.a3")).toContain("A trial is emailed once, at 100%");
    expect(slot("en", "pricing.d1.faq.a3")).toContain("Paid plans are emailed at 80% and at 100%");
    expect(slot("ar", "pricing.d1.faq.a3")).toContain("رسالة واحدة عند 100%");
    expect(slot("en", "pricing.d1.x.over2")).toBe(trialUsageNote("en"));
    expect(slot("ar", "pricing.d1.x.over2")).toBe(trialUsageNote("ar"));
    expect(en).toContain(trialCapNote("en"));
    expect(ar).toContain(trialCapNote("ar"));
    expect(en).toContain(trialUsageNote("en"));
    expect(ar).toContain(trialUsageNote("ar"));
    expect(en).toContain(overageNote("en"));
    expect(en).toContain(">Agreed<");
    expect(home).toContain(planTeaserLine("en", "starter"));
    expect(homeAr).toContain(planTeaserLine("ar", "scale"));
    expect(home).toContain("Stop losing leads to slow replies.");
    expect(home).toContain("Forward your portal lead emails to Sabbaq");
    expect(home.indexOf("Encrypt data in transit")).toBeLessThan(home.indexOf("Encrypt backups and keep them off-site in the EU"));
    expect(home.indexOf("Encrypt backups and keep them off-site in the EU")).toBeLessThan(home.indexOf("Put guardrails in code, not in a prompt"));
    expect(homeAr.indexOf("نشفّر البيانات أثناء نقلها")).toBeLessThan(homeAr.indexOf("نشفّر النسخ ونحفظها خارج الخادم في الاتحاد الأوروبي"));
    for (const html of [home, homeAr, en, ar]) {
      expect(html).not.toContain("Growth+");
      expect(html).not.toContain("Coming soon");
      expect(html).not.toContain("coming soon");
      expect(html).not.toContain("Google Sheets");
      expect(html.toLowerCase()).not.toContain("encrypted at rest");
    }
    expect(en).not.toContain(foundingBar("en"));
    expect(ar).not.toContain(foundingBar("ar"));
    expect(en).toContain("7-day trial");
    expect(ar).toContain("7 أيام");
    const text = llmsText("https://example.test");
    expect(text).toContain(backupLine("en"));
    expect(text).not.toContain("60 days");
    expect(text.toLowerCase()).not.toContain("encrypted at rest");
  });
});
