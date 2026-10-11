import { DEFAULT_APP_URL, DEFAULT_BILLING_EMAIL, siteConfig } from "../../site.config";
import { parseYouTubeId } from "./youtube";

export type Locale = "en" | "ar";

function validWhatsapp(value: string | null): string | null {
  if (!value) return null;
  if (!/^\d{8,15}$/.test(value)) return null;
  return value;
}

function validBooking(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") throw new Error("protocol");
    return url.toString();
  } catch {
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
    return null;
  }
}

/** The product app origin. Only https (or http on localhost). */
export function validApp(value: string | null): string {
  if (!value) return DEFAULT_APP_URL;
  try {
    const url = new URL(value);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("protocol");
    if (url.username || url.password) throw new Error("credentials");
    return url.origin;
  } catch {
    return DEFAULT_APP_URL;
  }
}

export function signupHref(locale: Locale, appUrl: string = site.appUrl, extra?: Record<string, string>): string {
  const url = new URL("/signup", `${appUrl}/`);
  url.searchParams.set("locale", locale);
  for (const [key, value] of Object.entries(extra ?? {})) url.searchParams.set(key, value);
  return url.toString();
}

export function loginHref(locale: Locale, appUrl: string = site.appUrl): string {
  const url = new URL("/login", `${appUrl}/`);
  url.searchParams.set("locale", locale);
  return url.toString();
}

const videoId = parseYouTubeId(siteConfig.videoUrl);

export const site = {
  siteUrl: siteConfig.siteUrl,
  canonicalOrigin: siteConfig.canonicalOrigin,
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
  hostname: siteConfig.siteUrlIsFinal ? new URL(siteConfig.canonicalOrigin).host : null,
};

export function isLocale(value: string): value is Locale {
  return value === "en" || value === "ar";
}

export function legalHref(locale: Locale, configured: string): string {
  if (/^https:\/\//.test(configured)) return configured;
  const path = configured.startsWith("/") ? configured : `/${configured}`;
  if (path.startsWith(`/${locale}/`)) return path;
  return `/${locale}${path}`;
}
