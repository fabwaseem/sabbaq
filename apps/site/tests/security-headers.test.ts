import { describe, expect, it } from "vitest";
import { homeGraph, jsonLd } from "@/lib/seo";
import { apiOriginFrom, siteSecurityHeaders } from "@/lib/security-headers";

function headers(apiOrigin = "") {
  return new Map(siteSecurityHeaders(apiOrigin).map((header) => [header.key, header.value]));
}

describe("marketing site security headers", () => {
  it("covers the baseline and the resources the page actually loads", () => {
    const set = headers("https://api.getsabbaq.com");
    expect(set.get("Strict-Transport-Security")).toBe("max-age=15552000; includeSubDomains");
    expect(set.get("X-Content-Type-Options")).toBe("nosniff");
    expect(set.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(set.get("X-Frame-Options")).toBe("DENY");
    expect(set.get("Permissions-Policy")).toContain("geolocation=()");
    const csp = set.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("font-src 'self'");
    expect(csp).toContain("https://www.youtube-nocookie.com");
    expect(csp).toContain("https://i.ytimg.com");
    expect(csp).toContain("https://static.cloudflareinsights.com");
    expect(csp).toContain("https://cloudflareinsights.com");
    expect(csp).toContain("https://api.getsabbaq.com");
    expect(csp).toContain("'unsafe-inline'");
    expect(csp).toContain("https://stats.getsabbaq.com");
    expect(csp).toContain("https://www.googletagmanager.com");
    expect(csp).toContain("https://*.google-analytics.com");
    expect(csp).toContain("https://*.analytics.google.com");
    expect(set.has("Content-Security-Policy-Report-Only")).toBe(false);
  });

  it("allows Umami and Google Analytics on the existing directives only", () => {
    const csp = headers("https://api.getsabbaq.com").get("Content-Security-Policy") ?? "";
    const directive = (name: string) => csp.split("; ").find((part) => part.startsWith(`${name} `)) ?? "";
    expect(directive("script-src")).toBe(
      "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://stats.getsabbaq.com https://www.googletagmanager.com",
    );
    expect(directive("connect-src")).toBe(
      "connect-src 'self' https://cloudflareinsights.com https://static.cloudflareinsights.com https://stats.getsabbaq.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://api.getsabbaq.com",
    );
    expect(directive("img-src")).toBe(
      "img-src 'self' data: https://i.ytimg.com https://*.google-analytics.com https://www.googletagmanager.com",
    );
    expect(directive("frame-src")).toBe("frame-src https://www.youtube-nocookie.com");
    expect(directive("font-src")).toBe("font-src 'self'");
    expect(directive("default-src")).toBe("default-src 'self'");
  });

  it("lets the inline JSON-LD script through the existing policy", () => {
    const csp = headers().get("Content-Security-Policy") ?? "";
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain("linkedin.com");
    expect(csp).not.toContain("instagram.com");
    expect(csp).not.toContain("tiktok.com");
    const payload = jsonLd([...homeGraph("https://getsabbaq.com"), { note: "</script>" }]);
    expect(payload).not.toContain("<");
    expect(payload).toContain("\\u003c");
    expect(payload).toContain("linkedin.com/company/getsabbaq");
    expect(payload).toContain("facebook.com/getsabbaq");
    expect(csp).not.toContain("facebook.com");
  });

  it("reads only the origin from the API URL", () => {
    expect(apiOriginFrom("https://api.getsabbaq.com/v1")).toBe("https://api.getsabbaq.com");
    expect(apiOriginFrom("not a url")).toBe("");
    expect(apiOriginFrom(undefined)).toBe("");
  });
});
