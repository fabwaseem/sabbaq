import { describe, expect, it } from "vitest";
import { buildHealth, versionCard } from "../src/admin/system-health";

describe("system health", () => {
  it("marks a timed-out site check down while the database check still returns", async () => {
    const secret = "supersecretvalue";
    const report = await buildHealth({
      site: new Promise(() => undefined),
      database: Promise.resolve("up"),
      env: { ADMIN_API_KEY: secret, DATABASE_URL: "postgres://user:password@db/app" },
      timeoutMs: 20,
    });
    expect(report.checks.site).toBe("down");
    expect(report.checks.database).toBe("up");
    expect(report.checks.api).toBe("up");
    expect(report.checks.r2).toBe("skipped");
    expect(JSON.stringify(report)).not.toContain(secret);
    expect(JSON.stringify(report)).not.toContain("postgres://");
    expect(versionCard({}).label).toBe("SHA not set");
  });
});
