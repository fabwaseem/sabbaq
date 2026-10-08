export interface Header {
  key: string;
  value: string;
}

const HSTS = "max-age=15552000; includeSubDomains";
const REFERRER = "strict-origin-when-cross-origin";
const PERMISSIONS = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";

/**
 * Enforced CSP. Next.js needs 'unsafe-inline'. The desk calls the API from the
 * server, so the browser policy stays on this origin. Fonts are self-hosted.
 * Development adds 'unsafe-eval' for the Next.js dev server.
 */
export function adminSecurityHeaders(nodeEnv: string = process.env.NODE_ENV ?? "production"): Header[] {
  const script = ["'self'", "'unsafe-inline'", "https://static.cloudflareinsights.com"];
  if (nodeEnv === "development") script.push("'unsafe-eval'");
  const csp = [
    "default-src 'self'",
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    `script-src ${script.join(" ")}`,
    "font-src 'self'",
    "connect-src 'self' https://cloudflareinsights.com https://static.cloudflareinsights.com",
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
