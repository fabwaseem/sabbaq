import { UMAMI_ORIGIN } from "../../site.config";

export interface Header {
  key: string;
  value: string;
}

const HSTS = "max-age=15552000; includeSubDomains";
const REFERRER = "strict-origin-when-cross-origin";
const PERMISSIONS = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";

/**
 * Enforced CSP. The inline motion flag and Next.js need 'unsafe-inline'.
 * Fonts are self-hosted. connect-src includes the API origin the form posts to,
 * plus the Cloudflare insights beacon, Umami and Google Analytics.
 */
export function siteSecurityHeaders(apiOrigin = ""): Header[] {
  const connect = [
    "'self'",
    "https://cloudflareinsights.com",
    "https://static.cloudflareinsights.com",
    UMAMI_ORIGIN,
    "https://*.google-analytics.com",
    "https://*.analytics.google.com",
    "https://www.googletagmanager.com",
    apiOrigin,
  ].filter(Boolean);
  const csp = [
    "default-src 'self'",
    "img-src 'self' data: https://i.ytimg.com https://*.google-analytics.com https://www.googletagmanager.com",
    "frame-src https://www.youtube-nocookie.com",
    `connect-src ${connect.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    `script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com ${UMAMI_ORIGIN} https://www.googletagmanager.com`,
    "font-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
  return [
    { key: "Strict-Transport-Security", value: HSTS },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: REFERRER },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: PERMISSIONS },
    { key: "Content-Security-Policy", value: csp },
  ];
}

export function apiOriginFrom(raw: string | undefined): string {
  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}
