import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONSENT_KEY,
  GA_CONFIG,
  demoRequestSubmittedParams,
  gaBootstrapScript,
  publicAnalytics,
  readConsent,
  track,
} from "@/lib/analytics";
import { indexNowBody, urlsFromSitemap } from "../scripts/indexnow.mjs";

afterEach(() => {
  vi.unstubAllEnvs();
  delete (globalThis as { window?: unknown }).window;
});

describe("analytics env gates", () => {
  it("renders nothing unless the public ids are set", () => {
    vi.stubEnv("NEXT_PUBLIC_UMAMI_SRC", "");
    vi.stubEnv("NEXT_PUBLIC_UMAMI_WEBSITE_ID", "");
    vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", "");
    expect(publicAnalytics()).toEqual({ umami: null, gaId: null });

    vi.stubEnv("NEXT_PUBLIC_UMAMI_SRC", "https://stats.getsabbaq.com/script.js");
    expect(publicAnalytics().umami).toBeNull();

    vi.stubEnv("NEXT_PUBLIC_UMAMI_WEBSITE_ID", "eb15dfba-1af3-4ecb-97b1-0cfcd02dee78");
    expect(publicAnalytics().umami).toEqual({
      src: "https://stats.getsabbaq.com/script.js",
      websiteId: "eb15dfba-1af3-4ecb-97b1-0cfcd02dee78",
    });

    vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", "not-a-ga-id");
    expect(publicAnalytics().gaId).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", "G-XFVC7XBS9S");
    expect(publicAnalytics().gaId).toBe("G-XFVC7XBS9S");
  });
});

describe("ga consent bootstrap", () => {
  it("sets denied consent defaults before config and keeps ads off", () => {
    const script = gaBootstrapScript("G-XFVC7XBS9S");
    const defaults = script.indexOf("gtag('consent','default'");
    const config = script.indexOf("gtag('config'");
    expect(defaults).toBeGreaterThan(-1);
    expect(config).toBeGreaterThan(defaults);
    expect(script).toContain("'analytics_storage':'denied'");
    expect(script).toContain("'ad_storage':'denied'");
    expect(script).toContain("'ad_user_data':'denied'");
    expect(script).toContain("'ad_personalization':'denied'");
    expect(script).toContain("'wait_for_update':500");
    expect(script).toContain("localStorage.getItem('sabbaq_consent')==='granted'");
    expect(script).toContain("gtag('consent','update',{'analytics_storage':'granted'})");
    expect(script).not.toContain("ad_storage':'granted'");
    expect(script).not.toContain("ad_user_data':'granted'");
    expect(script).not.toContain("ad_personalization':'granted'");
    expect(script).toContain("'anonymize_ip':true");
    expect(script).toContain("'allow_google_signals':false");
    expect(script).toContain("'allow_ad_personalization_signals':false");
    expect(GA_CONFIG).toEqual({
      anonymize_ip: true,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
  });

  it("stores only granted or denied", () => {
    expect(CONSENT_KEY).toBe("sabbaq_consent");
    expect(readConsent(null)).toBeNull();
    expect(readConsent("granted")).toBe("granted");
    expect(readConsent("denied")).toBe("denied");
    expect(readConsent("yes")).toBeNull();
  });
});

describe("analytics events", () => {
  it("sends the same params to umami and gtag and drops personal fields", () => {
    const umami: unknown[][] = [];
    const gtag: unknown[][] = [];
    (globalThis as { window?: unknown }).window = {
      umami: { track: (...args: unknown[]) => umami.push(args) },
      gtag: (...args: unknown[]) => gtag.push(args),
    };
    track("cta_book_demo", {
      section: "hero",
      locale: "ar",
      name: "Ada",
      phone: "+971500000000",
      email: "ada@example.com",
      message: "call me",
      empty: "",
    });
    const params = { section: "hero", locale: "ar" };
    expect(umami).toEqual([["cta_book_demo", params]]);
    expect(gtag).toEqual([["event", "cta_book_demo", params]]);
  });

  it("does nothing harmful when the trackers are missing", () => {
    (globalThis as { window?: unknown }).window = {};
    expect(() => track("cta_whatsapp", { locale: "en" })).not.toThrow();
  });

  it("records a demo submission only on HTTP 201, with locale, agents and utm", () => {
    expect(demoRequestSubmittedParams({ status: 200, locale: "en", agents: "1-10" })).toBeNull();
    expect(demoRequestSubmittedParams({ status: 400, locale: "en", agents: "1-10" })).toBeNull();
    expect(
      demoRequestSubmittedParams({
        status: 201,
        locale: "ar",
        agents: "11-30",
        utm: { source: "ig", medium: "social", campaign: "pilot", term: "dubai", content: "story", name: "nope" },
      }),
    ).toEqual({
      locale: "ar",
      agents: "11-30",
      utm_source: "ig",
      utm_medium: "social",
      utm_campaign: "pilot",
      utm_term: "dubai",
      utm_content: "story",
    });
  });
});

describe("default build output", () => {
  it("does not embed a tracker or the consent bar when analytics env is unset", () => {
    const html = readFileSync(".next/server/app/en.html", "utf8");
    expect(html).not.toContain("googletagmanager.com");
    expect(html).not.toContain("data-website-id");
    expect(html).not.toContain("data-domains");
    expect(html).not.toContain('id="cookie-consent"');
    expect(html).not.toContain("G-XFVC7XBS9S");
    expect(html).not.toContain("eb15dfba-1af3-4ecb-97b1-0cfcd02dee78");
    expect(html).not.toContain("stats.getsabbaq.com");
  });
});

describe("IndexNow", () => {
  it("publishes the key file as the exact key", () => {
    expect(readFileSync("public/042fe4d680815bf7b231d645f35f058b.txt", "utf8")).toBe("042fe4d680815bf7b231d645f35f058b");
  });

  it("builds the IndexNow body from every sitemap url", () => {
    process.env.INDEXNOW_KEY = "042fe4d680815bf7b231d645f35f058b";
    expect(readFileSync("scripts/indexnow.mjs", "utf8")).not.toContain("042fe4d680815bf7b231d645f35f058b");
    const urls = urlsFromSitemap(`<?xml version="1.0"?>
      <urlset>
        <url><loc>https://getsabbaq.com/en</loc></url>
        <url><loc>https://getsabbaq.com/ar</loc></url>
      </urlset>`);
    expect(urls).toEqual(["https://getsabbaq.com/en", "https://getsabbaq.com/ar"]);
    expect(indexNowBody(urls)).toEqual({
      host: "getsabbaq.com",
      key: "042fe4d680815bf7b231d645f35f058b",
      keyLocation: "https://getsabbaq.com/042fe4d680815bf7b231d645f35f058b.txt",
      urlList: ["https://getsabbaq.com/en", "https://getsabbaq.com/ar"],
    });
  });
});
