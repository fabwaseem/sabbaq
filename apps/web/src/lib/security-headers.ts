export interface Header {
  key: string;
  value: string;
}

const HSTS = "max-age=15552000; includeSubDomains";
const REFERRER = "strict-origin-when-cross-origin";
const PADDLE_CHECKOUT = ["https://buy.paddle.com", "https://sandbox-buy.paddle.com", "https://checkout.paddle.com", "https://sandbox-checkout.paddle.com"];
const PERMISSIONS = `camera=(), microphone=(), geolocation=(), payment=(self ${PADDLE_CHECKOUT.map((origin) => `"${origin}"`).join(" ")}), usb=()`;
const TURNSTILE = "https://challenges.cloudflare.com";
/** Production CDN, then the sandbox CDN the overlay stylesheet and script use after Environment.set("sandbox"). */
const PADDLE_CDN = ["https://cdn.paddle.com", "https://sandbox-cdn.paddle.com"];
/** Facebook JS SDK for WhatsApp Embedded Signup. Frames are the login dialog. */
const FACEBOOK_JS = "https://connect.facebook.net";
const FACEBOOK_FRAMES = ["https://www.facebook.com", "https://web.facebook.com"];
const FACEBOOK_GRAPH = "https://graph.facebook.com";

/**
 * Enforced CSP. Next.js injects inline bootstrap scripts, so script-src allows
 * 'unsafe-inline'. A nonce policy can blank the page, so this stays enforced
 * rather than report-only. The browser talks to this origin (/api), which
 * proxies the API. Fonts are self-hosted. Paddle.js loads from the production
 * CDN; sandbox checkout also loads its overlay from sandbox-cdn.paddle.com and
 * frames sandbox-buy.paddle.com. Live checkout is framed from buy.paddle.com
 * and checkout.paddle.com, with sandbox-checkout.paddle.com beside them.
 * Facebook hosts are only what
 * Embedded Signup loads: the SDK script, its app_config fetch on the same
 * host, the login frames, and the Graph API.
 */
export function dashboardSecurityHeaders(nodeEnv: string = process.env.NODE_ENV ?? "production"): Header[] {
  const script = ["'self'", "'unsafe-inline'", "https://static.cloudflareinsights.com", TURNSTILE, ...PADDLE_CDN, FACEBOOK_JS];
  if (nodeEnv === "development") script.push("'unsafe-eval'");
  const connect = ["'self'", "https://cloudflareinsights.com", "https://static.cloudflareinsights.com", TURNSTILE, ...PADDLE_CDN, ...PADDLE_CHECKOUT, FACEBOOK_JS, FACEBOOK_GRAPH, ...FACEBOOK_FRAMES];
  const csp = [
    "default-src 'self'",
    `frame-src ${[TURNSTILE, ...PADDLE_CHECKOUT, ...FACEBOOK_FRAMES].join(" ")}`,
    "img-src 'self' data: blob:",
    `style-src 'self' 'unsafe-inline' ${PADDLE_CDN.join(" ")}`,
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
