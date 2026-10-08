import { describe, expect, it } from "vitest";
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
    expect(set.has("Content-Security-Policy-Report-Only")).toBe(false);
  });

  it("reads only the origin from the API URL", () => {
    expect(apiOriginFrom("https://api.getsabbaq.com/v1")).toBe("https://api.getsabbaq.com");
    expect(apiOriginFrom("not a url")).toBe("");
    expect(apiOriginFrom(undefined)).toBe("");
  });
});
