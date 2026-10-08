import { siteConfig } from "../../site.config";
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

const videoId = parseYouTubeId(siteConfig.videoUrl);

export const site = {
  siteUrl: siteConfig.siteUrl,
  siteUrlIsFinal: siteConfig.siteUrlIsFinal,
  allowIndexing: siteConfig.allowIndexing && siteConfig.siteUrlIsFinal,
  contentPreview: siteConfig.contentPreview,
  bookingUrl: validBooking(siteConfig.bookingUrl),
  whatsappNumber: validWhatsapp(siteConfig.whatsappNumber),
  videoUrl: videoId ? siteConfig.videoUrl : null,
  videoId,
  videoDuration: siteConfig.videoDuration,
  apiUrl: validApi(siteConfig.apiUrl),
  privacyUrl: siteConfig.privacyUrl,
  termsUrl: siteConfig.termsUrl,
  replyKeywordAr: siteConfig.replyKeywordAr,
  showPlaceholderBanner: siteConfig.showPlaceholderBanner,
  hostname: siteConfig.siteUrlIsFinal ? new URL(siteConfig.siteUrl).host : null,
};

export type MissingKey = "booking" | "whatsapp" | "domain" | "api" | "video";

export function missingKeys(): MissingKey[] {
  const keys: MissingKey[] = [];
  if (!site.bookingUrl) keys.push("booking");
  if (!site.whatsappNumber) keys.push("whatsapp");
  if (!site.siteUrlIsFinal) keys.push("domain");
  if (!site.apiUrl) keys.push("api");
  if (!site.videoId) keys.push("video");
  return keys;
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
