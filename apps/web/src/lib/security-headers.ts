export interface Header {
  key: string;
  value: string;
}

const HSTS = "max-age=15552000; includeSubDomains";
const REFERRER = "strict-origin-when-cross-origin";
const PADDLE_CHECKOUT = ["https://buy.paddle.com", "https://sandbox-buy.paddle.com"];
const PERMISSIONS = `camera=(), microphone=(), geolocation=(), payment=(self ${PADDLE_CHECKOUT.map((origin) => `"${origin}"`).join(" ")}), usb=()`;
const TURNSTILE = "https://challenges.cloudflare.com";
const PADDLE_JS = "https://cdn.paddle.com";

/**
 * Enforced CSP. Next.js injects inline bootstrap scripts, so script-src allows
 * 'unsafe-inline'. A nonce policy can blank the page, so this stays enforced
 * rather than report-only. The browser talks to this origin (/api), which
 * proxies the API. Fonts are self-hosted. Paddle.js loads from its CDN and
 * renders checkout in a frame on buy.paddle.com.
 */
export function dashboardSecurityHeaders(nodeEnv: string = process.env.NODE_ENV ?? "production"): Header[] {
  const script = ["'self'", "'unsafe-inline'", "https://static.cloudflareinsights.com", TURNSTILE, PADDLE_JS];
  if (nodeEnv === "development") script.push("'unsafe-eval'");
  const connect = ["'self'", "https://cloudflareinsights.com", "https://static.cloudflareinsights.com", TURNSTILE, PADDLE_JS, ...PADDLE_CHECKOUT];
  const csp = [
    "default-src 'self'",
    `frame-src ${[TURNSTILE, ...PADDLE_CHECKOUT].join(" ")}`,
    "img-src 'self' data: blob:",
    `style-src 'self' 'unsafe-inline' ${PADDLE_JS}`,
    `script-src ${script.join(" ")}`,
    "font-src 'self'",
    `connect-src ${connect.join(" ")}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
  return baseline(csp);
}

function baseline(csp: string): Header[] {
  return [
    { key: "Strict-Transport-Security", value: HSTS },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: REFERRER },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: PERMISSIONS },
    { key: "Content-Security-Policy", value: csp },
  ];
}
