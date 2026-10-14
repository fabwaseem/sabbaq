import assert from "node:assert/strict";
import test from "node:test";
import { dashboardSecurityHeaders } from "../src/lib/security-headers.ts";

function mapOf(nodeEnv: string) {
  return new Map(dashboardSecurityHeaders(nodeEnv).map((header) => [header.key, header.value]));
}

test("dashboard responses carry the security baseline and a Next-compatible CSP", () => {
  const headers = mapOf("production");
  assert.equal(headers.get("Strict-Transport-Security"), "max-age=15552000; includeSubDomains");
  assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(headers.get("X-Frame-Options"), "DENY");
  assert.match(headers.get("Permissions-Policy") ?? "", /camera=\(\)/);
  const csp = headers.get("Content-Security-Policy") ?? "";
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /font-src 'self'/);
  assert.match(csp, /script-src[^;]*'unsafe-inline'/);
  assert.match(csp, /script-src[^;]*https:\/\/static\.cloudflareinsights\.com/);
  assert.match(csp, /connect-src[^;]*'self'/);
  assert.match(csp, /connect-src[^;]*https:\/\/cloudflareinsights\.com/);
  assert.match(csp, /script-src[^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.match(csp, /frame-src https:\/\/challenges\.cloudflare\.com https:\/\/buy\.paddle\.com https:\/\/sandbox-buy\.paddle\.com https:\/\/checkout\.paddle\.com https:\/\/sandbox-checkout\.paddle\.com https:\/\/www\.facebook\.com https:\/\/web\.facebook\.com(;|$)/);
  assert.match(csp, /script-src[^;]*https:\/\/cdn\.paddle\.com[^;]*https:\/\/sandbox-cdn\.paddle\.com/);
  assert.match(csp, /style-src[^;]*https:\/\/cdn\.paddle\.com[^;]*https:\/\/sandbox-cdn\.paddle\.com/);
  assert.match(csp, /connect-src[^;]*https:\/\/cdn\.paddle\.com[^;]*https:\/\/sandbox-cdn\.paddle\.com/);
  assert.match(csp, /connect-src[^;]*https:\/\/buy\.paddle\.com[^;]*https:\/\/sandbox-buy\.paddle\.com/);
  assert.match(csp, /connect-src[^;]*https:\/\/checkout\.paddle\.com[^;]*https:\/\/sandbox-checkout\.paddle\.com/);
  assert.match(csp, /script-src[^;]*https:\/\/connect\.facebook\.net/);
  assert.match(csp, /connect-src[^;]*https:\/\/connect\.facebook\.net/);
  assert.match(csp, /connect-src[^;]*https:\/\/graph\.facebook\.com/);
  assert.match(csp, /connect-src[^;]*https:\/\/www\.facebook\.com/);
  assert.match(csp, /connect-src[^;]*https:\/\/web\.facebook\.com/);
  assert.match(headers.get("Permissions-Policy") ?? "", /payment=\(self "https:\/\/buy\.paddle\.com" "https:\/\/sandbox-buy\.paddle\.com" "https:\/\/checkout\.paddle\.com" "https:\/\/sandbox-checkout\.paddle\.com"\)/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.equal(headers.has("Content-Security-Policy-Report-Only"), false);
});

test("dashboard dev CSP allows the Next.js refresh runtime", () => {
  const csp = mapOf("development").get("Content-Security-Policy") ?? "";
  assert.match(csp, /unsafe-eval/);
});
