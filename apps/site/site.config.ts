// Placeholders below can be overridden by env at build time.
// The production origin is the one public host that may be indexed.
const rawWhatsapp = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || process.env.NEXT_PUBLIC_WHATSAPP || "";

export const PRODUCTION_SITE_URL = "https://getsabbaq.com";
/** The product app, where the self-serve trial signup lives. */
export const DEFAULT_APP_URL = "https://app.getsabbaq.com";
/** Guarantee claims and billing questions. */
export const DEFAULT_BILLING_EMAIL = "billing@getsabbaq.com";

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

/** Trial and sign-in links. Off unless the build sets this to the string true. */
export function decideAppLinks(value: string | undefined = process.env.NEXT_PUBLIC_APP_LINKS_ENABLED): boolean {
  return value === "true";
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
  appUrl: process.env.NEXT_PUBLIC_APP_URL || DEFAULT_APP_URL,
  refundUrl: process.env.NEXT_PUBLIC_REFUND_URL || "/refund",
  billingEmail: process.env.NEXT_PUBLIC_BILLING_EMAIL || DEFAULT_BILLING_EMAIL,
  // Read at build time from the resolved site URL. Draft pages stay hidden unless CONTENT_PREVIEW=true.
  allowIndexing: decideIndexing(siteUrl),
  contentPreview: process.env.CONTENT_PREVIEW === "true",
  /** Trial, sign-in, and other links into the product app. Inlined at build from NEXT_PUBLIC_APP_LINKS_ENABLED. */
  appLinksEnabled: decideAppLinks(),
} as const;
