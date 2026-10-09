// Placeholders below can be overridden by env at build time.
// The production origin is the one public host that may be indexed.
const rawWhatsapp = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || process.env.NEXT_PUBLIC_WHATSAPP || "";

export const PRODUCTION_SITE_URL = "https://getsabbaq.com";

/** Host the cookieless Umami tracker is allowed to run on. */
export const UMAMI_DOMAIN = "getsabbaq.com";
/** Self-hosted Umami origin. CSP allows this host; the script URL itself comes from env. */
export const UMAMI_ORIGIN = "https://stats.getsabbaq.com";

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "http://localhost:3000");

/** Index only the production origin. SITE_INDEXING=false forces indexing off. No opt-in variable is required. */
export function decideIndexing(url: string, siteIndexing: string | undefined = process.env.SITE_INDEXING): boolean {
  if (siteIndexing === "false") return false;
  try {
    return new URL(url).origin === PRODUCTION_SITE_URL;
  } catch {
    return false;
  }
}

export const siteConfig = {
  siteUrl,
  siteUrlIsFinal: Boolean(process.env.NEXT_PUBLIC_SITE_URL),
  bookingUrl: process.env.NEXT_PUBLIC_BOOKING_URL || process.env.NEXT_PUBLIC_CALENDAR_URL || null,
  whatsappNumber: rawWhatsapp.replace(/\D/g, "") || null,
  videoUrl: process.env.NEXT_PUBLIC_VIDEO_URL || "https://youtu.be/4TG__7X-3-k",
  videoDuration: "1:15",
  privacyUrl: process.env.NEXT_PUBLIC_PRIVACY_URL || "/privacy",
  termsUrl: process.env.NEXT_PUBLIC_TERMS_URL || "/terms",
  replyKeywordAr: process.env.NEXT_PUBLIC_REPLY_KEYWORD_AR || "TRIAL",
  apiUrl: process.env.NEXT_PUBLIC_API_URL || null,
  // Read at build time from the resolved site URL. Draft pages stay hidden unless CONTENT_PREVIEW=true.
  allowIndexing: decideIndexing(siteUrl),
  contentPreview: process.env.CONTENT_PREVIEW === "true",
  showPlaceholderBanner: process.env.NEXT_PUBLIC_SHOW_PLACEHOLDERS !== "false",
} as const;
