import { DEFAULT_APP_URL, DEFAULT_BILLING_EMAIL, siteConfig } from "../../site.config";
import { parseYouTubeId } from "./youtube";

export type Locale = "en" | "ar";

function validWhatsapp(value: string | null): string | null {
  if (!value) return null;
  if (!/^\d{8,15}$/.test(value)) {
    console.warn("[site] WhatsApp number is unset (expected 8–15 digits).");
    return null;
  }
  return value;
}

function validBooking(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") throw new Error("protocol");
    return url.toString();
  } catch {
    console.warn("[site] Booking URL is unset (expected an https URL).");
    return null;
  }
}

function validApi(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("protocol");
    return url.toString().replace(/\/$/, "");
  } catch {
    console.warn("[site] API URL is unset (expected an http(s) URL).");
    return null;
  }
}

/** The product app origin. Only https (or http on localhost) so a bad env cannot point CTAs elsewhere. */
export function validApp(value: string | null): string {
  if (!value) return DEFAULT_APP_URL;
  try {
    const url = new URL(value);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("protocol");
    if (url.username || url.password) throw new Error("credentials");
    return url.origin;
  } catch {
    console.warn("[site] App URL is invalid; using the default.");
    return DEFAULT_APP_URL;
  }
}

/** Self-serve trial signup in the product app, opened in the visitor's language. */
export function signupHref(locale: Locale, appUrl: string = site.appUrl, extra?: Record<string, string>): string {
  const url = new URL("/signup", `${appUrl}/`);
  url.searchParams.set("locale", locale);
  if (extra) {
    for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value);
  }
  return url.toString();
}

/** Product sign-in, opened in the visitor's language. */
export function loginHref(locale: Locale, appUrl: string = site.appUrl): string {
  const url = new URL("/login", `${appUrl}/`);
  url.searchParams.set("locale", locale);
  return url.toString();
}

const videoId = parseYouTubeId(siteConfig.videoUrl);

export const site = {
  siteUrl: siteConfig.siteUrl,
  siteUrlIsFinal: siteConfig.siteUrlIsFinal,
  allowIndexing: siteConfig.allowIndexing,
  contentPreview: siteConfig.contentPreview,
  bookingUrl: validBooking(siteConfig.bookingUrl),
  whatsappNumber: validWhatsapp(siteConfig.whatsappNumber),
  videoUrl: videoId ? siteConfig.videoUrl : null,
  videoId,
  videoDuration: siteConfig.videoDuration,
  apiUrl: validApi(siteConfig.apiUrl),
  appUrl: validApp(siteConfig.appUrl),
  privacyUrl: siteConfig.privacyUrl,
  termsUrl: siteConfig.termsUrl,
  refundUrl: siteConfig.refundUrl,
  billingEmail: /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(siteConfig.billingEmail) ? siteConfig.billingEmail : DEFAULT_BILLING_EMAIL,
  replyKeywordAr: siteConfig.replyKeywordAr,
  hostname: siteConfig.siteUrlIsFinal ? new URL(siteConfig.siteUrl).host : null,
  appLinksEnabled: siteConfig.appLinksEnabled,
};

/** A link into the product app, or a signup / login path. */
export function isProductHref(href: string): boolean {
  const value = href.trim();
  if (!value || value.startsWith("#") || value.startsWith("mailto:") || value.startsWith("tel:")) return false;
  let url: URL;
  try {
    url = new URL(value, "http://localhost");
  } catch {
    return false;
  }
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (/(?:^|\/)(signup|login)$/i.test(path)) return true;
  try {
    const hosts = new Set([new URL(site.appUrl).host, new URL(DEFAULT_APP_URL).host]);
    if (hosts.has(url.host)) return true;
  } catch {
    return false;
  }
  return false;
}

export function allowHref(href: string): boolean {
  return site.appLinksEnabled || !isProductHref(href);
}

export function bookDemoHref(locale: Locale): string {
  return `/${locale}/book`;
}

export function isLocale(value: string): value is Locale {
  return value === "en" || value === "ar";
}

export function legalHref(locale: Locale, configured: string): string {
  if (/^https:\/\//.test(configured)) return configured;
  const path = configured.startsWith("/") ? configured : `/${configured}`;
  if (path.startsWith(`/${locale}/`)) return path;
  return `/${locale}${path}`;
}

export function keywordIsArabic(keyword: string): boolean {
  return /\p{Script=Arabic}/u.test(keyword);
}
