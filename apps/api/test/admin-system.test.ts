import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { AdminSystemController } from "../src/admin/system.controller";
import { buildHealth, versionCard } from "../src/admin/system-health";
import { presentLimitKey, restoreStale, touchHeartbeat } from "../src/admin/system-queues";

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

  it("retries a job through pg-boss, hashes limit keys, and flags an old restore test", async () => {
    const source = readFileSync(new URL("../src/admin/system.controller.ts", import.meta.url), "utf8");
    expect(source).not.toContain('UPDATE "pgboss"');
    const retried: string[] = [];
    const logs: string[] = [];
    const beats: Date[] = [];
    await touchHeartbeat({
      upsert: async (args) => {
        beats.push(args.update.beatAt);
      },
    });
    expect(beats).toHaveLength(1);
    const controller = new AdminSystemController(
      {
        rateLimitCounter: { findMany: async () => [{ key: "login:ip:1.2.3.4", count: 3 }] },
        piiAccessLog: { create: async () => { logs.push("raw"); return {}; } },
      } as never,
      { record: async () => undefined } as never,
      { retryJob: async (id: string) => { retried.push(id); } } as never,
    );
    await controller.retry({ adminActor: { email: "owner@getsabbaq.com", role: "owner" } } as never, "job_1");
    expect(retried).toEqual(["job_1"]);
    const hidden = await controller.limits({ adminActor: { role: "ops", email: "ops@getsabbaq.com" } } as never, "1");
    expect(JSON.stringify(hidden)).not.toContain("1.2.3.4");
    expect(presentLimitKey("login:ip:1.2.3.4", false).suffix).toHaveLength(8);
    const shown = await controller.limits({ adminActor: { role: "owner", email: "owner@getsabbaq.com" } } as never, "1");
    expect(JSON.stringify(shown)).toContain("1.2.3.4");
    expect(logs).toEqual(["raw"]);
    const old = new Date("2026-01-01T00:00:00.000Z");
    expect(restoreStale(old, new Date("2026-10-10T00:00:00.000Z"))).toBe(true);
  });
});
