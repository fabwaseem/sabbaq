// ⚠ PLACEHOLDERS. Every value below can be overridden by env at build time.
// getsabbaq.com is NOT purchased. Don't hard-code a domain anywhere else.
const rawWhatsapp = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || process.env.NEXT_PUBLIC_WHATSAPP || "";

export const siteConfig = {
  siteUrl:
    process.env.NEXT_PUBLIC_SITE_URL ??
    (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "http://localhost:3000"),
  siteUrlIsFinal: Boolean(process.env.NEXT_PUBLIC_SITE_URL),
  bookingUrl: process.env.NEXT_PUBLIC_BOOKING_URL || process.env.NEXT_PUBLIC_CALENDAR_URL || null,
  whatsappNumber: rawWhatsapp.replace(/\D/g, "") || null,
  videoUrl: process.env.NEXT_PUBLIC_VIDEO_URL || "https://youtu.be/4TG__7X-3-k",
  videoDuration: "1:15",
  privacyUrl: process.env.NEXT_PUBLIC_PRIVACY_URL || "/privacy",
  termsUrl: process.env.NEXT_PUBLIC_TERMS_URL || "/terms",
  replyKeywordAr: process.env.NEXT_PUBLIC_REPLY_KEYWORD_AR || "PILOT",
  apiUrl: process.env.NEXT_PUBLIC_API_URL || null,
  // SITE_INDEXING=true is the cutover switch. NEXT_PUBLIC_ALLOW_INDEXING is the older name.
  // Indexing also requires NEXT_PUBLIC_SITE_URL (see allowIndexing in src/lib/config.ts).
  // Both flags are read at build time. Draft pages stay hidden unless CONTENT_PREVIEW=true.
  allowIndexing: process.env.SITE_INDEXING === "true" || process.env.NEXT_PUBLIC_ALLOW_INDEXING === "true",
  contentPreview: process.env.CONTENT_PREVIEW === "true",
  showPlaceholderBanner: process.env.NEXT_PUBLIC_SHOW_PLACEHOLDERS !== "false",
} as const;
