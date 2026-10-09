import { describe, expect, it } from "vitest";
import { adminSecurityHeaders } from "../src/lib/security-headers";

function headers(nodeEnv: string) {
  return new Map(adminSecurityHeaders(nodeEnv).map((header) => [header.key, header.value]));
}

describe("admin security headers", () => {
  it("covers the baseline and a Next-compatible CSP", () => {
    const set = headers("production");
    expect(set.get("Strict-Transport-Security")).toBe("max-age=15552000; includeSubDomains");
    expect(set.get("X-Content-Type-Options")).toBe("nosniff");
    expect(set.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(set.get("X-Frame-Options")).toBe("DENY");
    expect(set.get("Permissions-Policy")).toContain("microphone=()");
    const csp = set.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("font-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("https://static.cloudflareinsights.com");
    expect(csp).toContain("https://cloudflareinsights.com");
    expect(csp).toContain("'unsafe-inline'");
    expect(csp).not.toContain("unsafe-eval");
    expect(set.has("Content-Security-Policy-Report-Only")).toBe(false);
  });

  it("allows eval only while the Next.js dev server is running", () => {
    expect(headers("development").get("Content-Security-Policy")).toContain("unsafe-eval");
  });
});
