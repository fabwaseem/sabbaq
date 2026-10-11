import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { siteNumbers } from "../../../content/site/site-numbers";
import { site } from "../src/lib/config";
import { slot } from "../src/lib/deck";
import { mailtoLink } from "../src/lib/email-off";

const POSITIONING =
  "Every Property Finder and Bayut lead answered in seconds, in Arabic or English, on your existing WhatsApp number. Median under 5 minutes, or your month back.";

describe("verified site facts", () => {
  it("keeps plan prices, caps, overage and annual billing", () => {
    expect(siteNumbers.plans.starter).toMatchObject({ price: 790, agents: 5, numbers: 1, conversations: 300 });
    expect(siteNumbers.plans.growth).toMatchObject({ price: 1490, agents: 20, numbers: 1, conversations: 1000 });
    expect(siteNumbers.plans.scale).toMatchObject({ price: 2990, agents: null, numbers: 3, conversations: 3000 });
    expect(siteNumbers.plans.enterprise).toMatchObject({ price: 4990, agents: null, numbers: 10, conversations: null });
    expect(siteNumbers.overage).toMatchObject({ aed: 50, per: 100, paidPlansOnly: true });
    expect(siteNumbers.annual).toEqual({ payMonths: 10, receiveMonths: 12 });
  });

  it("keeps the standard trial separate from the founding offer", () => {
    expect(siteNumbers.trialDays).toBe(14);
    expect(siteNumbers.trial).toMatchObject({ agents: 5, numbers: 1, conversations: 100, soft: true });
    expect(siteNumbers.foundingTrialDays).toBe(30);
    expect(siteNumbers.founding.total).toBe(10);
    expect(siteNumbers.founding.endsAt).toBe("2026-12-31T20:00:00.000Z");
    expect(siteNumbers.foundingTrial).toMatchObject({ agents: null, numbers: 1, conversations: 100 });
    expect(siteNumbers.guaranteeMinutes).toBe(5);
    expect(siteNumbers.sla).toBe("5:00");
  });

  it("uses the approved positioning line and the Arabic trial keyword", () => {
    expect(slot("en", "home.s03.sub")).toBe(POSITIONING);
    expect(site.replyKeywordAr).toBe("تجربة");
    const form = JSON.parse(readFileSync(path.resolve(__dirname, "../../../content/site/form.copy.json"), "utf8"));
    expect(form.ar.pilot_line).toContain("«تجربة»");
  });

  it("wraps mailto links so Cloudflare cannot rewrite them", () => {
    expect(mailtoLink("billing@getsabbaq.com")).toContain("<!--email_off-->");
    expect(mailtoLink("billing@getsabbaq.com")).toContain("mailto:billing@getsabbaq.com");
  });
});
