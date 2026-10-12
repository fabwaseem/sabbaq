import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { AdminSystemController } from "../src/modules/admin/system.controller";
import { buildHealth, versionCard } from "../src/modules/admin/system-health";
import { presentLimitKey, restoreStale, touchHeartbeat } from "../src/modules/admin/system-queues";
import { presentEnv } from "../src/modules/admin/env-view";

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
    const source = readFileSync(new URL("../src/modules/admin/system.controller.ts", import.meta.url), "utf8");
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

  it("lists only allowlisted env names and hides secret values", () => {
    const owner = JSON.stringify(presentEnv({
      ADMIN_API_KEY: "supersecretvalue",
      DATABASE_URL: "postgres://user:password@localhost/db",
      PADDLE_PRICE_GROWTH_MONTH: "pri_growth_secret_m",
      NOT_ON_THE_LIST: "visible-by-mistake",
    }, "owner"));
    expect(owner).not.toContain("supersecretvalue");
    expect(owner).not.toContain("postgres://");
    expect(owner).not.toContain("NOT_ON_THE_LIST");
    expect(owner).not.toContain("visible-by-mistake");
    expect(owner).toContain("et_m");
    const ops = JSON.stringify(presentEnv({ PADDLE_PRICE_GROWTH_MONTH: "pri_growth_secret_m" }, "ops"));
    expect(ops).not.toContain("et_m");
    expect(ops).toContain("\"value\":\"set\"");
  });
});
