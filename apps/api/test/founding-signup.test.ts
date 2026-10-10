import { readFileSync } from "fs";
import { join } from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeskService } from "../src/desk.service";
import { GeminiService } from "../src/gemini";
import { OnboardingService } from "../src/onboarding";
import type { PrismaService } from "../src/prisma.service";
import { WhatsAppService } from "../src/whatsapp";
import { AdminWorkspacesController } from "../src/admin/admin-workspaces.controller";
import { agentCap } from "../src/plan-limits";
import { fromWorkspace, type ResolvedWorkspace } from "../src/tenancy";

const owner = {
  userId: "user-1",
  termsVersion: "t-1",
  dpaVersion: "d-1",
  acceptedAt: new Date("2026-10-10T08:00:00Z"),
};

afterEach(() => {
  vi.useRealTimers();
  delete process.env.PRODUCT_MODE;
});

describe("self-serve founding flag", () => {
  it("marks a new owner workspace founding while spots remain, and not an admin-created one", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-10T08:00:00Z"));
    const db = signupDb();
    const desk = deskOf(db);
    const created = await desk.createWorkspace({ name: "Palm Homes", slug: "palm", brandName: "Palm" }, owner);
    expect(created).toMatchObject({ founding: true });
    expect(db.locks).toBe(1);

    const admin = await desk.createWorkspace({ name: "Admin Made", slug: "admin-made", brandName: "Admin" });
    expect(admin.founding).not.toBe(true);
    expect(db.locks).toBe(1);
  });

  it("stops at 10 even when two signups race, and closes after 31 Dec 2026 in Dubai", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T19:59:59Z"));
    const db = signupDb(9);
    const desk = deskOf(db);
    const [a, b] = await Promise.all([
      desk.createWorkspace({ name: "Tenth", slug: "tenth", brandName: "Tenth" }, owner),
      desk.createWorkspace({ name: "Eleventh", slug: "eleventh", brandName: "Eleventh" }, { ...owner, userId: "user-2" }),
    ]);
    const flagged = [a, b].filter((row) => row.founding === true);
    expect(flagged).toHaveLength(1);
    expect(db.rows.filter((row) => row.founding === true)).toHaveLength(10);

    vi.setSystemTime(new Date("2026-12-31T20:00:00Z"));
    const late = signupDb(0);
    const closed = await deskOf(late).createWorkspace({ name: "Late", slug: "late", brandName: "Late" }, owner);
    expect(closed.founding).not.toBe(true);
  });
});

describe("founding trial agent cap", () => {
  it("removes the agent cap only while a founding workspace is on trial", () => {
    process.env.PRODUCT_MODE = "1";
    expect(agentCap("trial", { founding: true, billingStatus: "trialing" })).toBeNull();
    expect(agentCap("trial", { founding: true, billingStatus: null })).toBeNull();
    expect(agentCap("trial", { founding: true, billingStatus: "active" })).toBe(5);
    expect(agentCap("trial", { founding: false, billingStatus: "trialing" })).toBe(5);
    expect(agentCap("scale", { founding: true, billingStatus: "active" })).toBeNull();
  });

  it("lets a founding trial add a sixth agent", async () => {
    process.env.PRODUCT_MODE = "1";
    const agents = Array.from({ length: 5 }, (_, index) => ({
      id: `a${index}`,
      phone: `+97150000000${index}`,
      active: true,
      sortOrder: index,
      isFallback: false,
    }));
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "a-new", ...data }));
    const prisma = { agent: { findMany: async () => agents, create, update: vi.fn() } };
    const desk = new DeskService(prisma as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    vi.spyOn(desk, "getSettings").mockResolvedValue(workspace({ founding: true, billingStatus: "trialing", plan: "trial" }));
    await desk.createAgent({ name: "Sixth", phone: "+971509999999", languages: ["en"], areas: [] }, "ws-1");
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("admin founding toggle", () => {
  it("sets the flag without touching price lock", async () => {
    const updates: Array<Record<string, unknown>> = [];
    const audits: Array<{ action: string; meta?: Record<string, unknown> }> = [];
    const controller = new AdminWorkspacesController(
      {} as never,
      { record: async (input: { action: string; meta?: Record<string, unknown> }) => { audits.push(input); } } as never,
      {} as never,
      {
        workspace: {
          findUnique: async () => ({ id: "ws-1", slug: "palm", shadowMode: true, billingStatus: "trialing", trialEndsAt: null }),
          update: async ({ data }: { data: Record<string, unknown> }) => {
            updates.push(data);
            return data;
          },
        },
      } as never,
    );
    const on = await controller.setFounding({ adminActor: { email: "ops@getsabbaq.com" } } as never, "ws-1", { founding: true });
    const off = await controller.setFounding({ adminActor: { email: "ops@getsabbaq.com" } } as never, "ws-1", { founding: "false" });
    expect(on).toEqual({ ok: true, founding: true });
    expect(off).toEqual({ ok: true, founding: false });
    expect(updates).toEqual([{ founding: true }, { founding: false }]);
    expect(audits.map((row) => row.action)).toEqual(["workspace.founding", "workspace.founding"]);
    expect(JSON.stringify(updates)).not.toContain("priceLocked");
  });
});

describe("sla default migration", () => {
  it("changes only the column default", () => {
    const sql = readFileSync(join(__dirname, "../prisma/migrations/20261011360000_sla_default_five/migration.sql"), "utf8");
    expect(sql).toContain('ALTER TABLE "Settings" ALTER COLUMN "slaMinutes" SET DEFAULT 5');
    expect(sql).toContain('ALTER TABLE "Workspace" ALTER COLUMN "slaMinutes" SET DEFAULT 5');
    expect(sql.toLowerCase()).not.toMatch(/\bupdate\b/);
  });
});

function deskOf(prisma: unknown) {
  return new DeskService(prisma as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
}

function signupDb(foundingAlready = 0) {
  const rows: Array<Record<string, unknown>> = Array.from({ length: foundingAlready }, (_, index) => ({
    id: `seed-${index}`,
    slug: `seed-${index}`,
    founding: true,
  }));
  let chain = Promise.resolve();
  let locks = 0;
  const api = {
    get locks() {
      return locks;
    },
    rows,
    workspace: {
      findUnique: async () => null,
      findMany: async (args?: { where?: { founding?: boolean } }) =>
        rows.filter((row) => args?.where?.founding === undefined || row.founding === args.where.founding),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `ws-${rows.length + 1}`, ...data };
        rows.push(row);
        return row;
      },
    },
    $queryRawUnsafe: async (sql: string) => {
      expect(sql).toContain("pg_advisory_xact_lock");
      locks += 1;
      return [{ locked: "t" }];
    },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => {
      const run = chain.then(() => fn(api));
      chain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
  return api;
}

function workspace(fields: Record<string, unknown>): ResolvedWorkspace {
  return fromWorkspace({
    id: "ws-1",
    slug: "ws-1",
    name: "Desk",
    brandName: "Desk",
    languages: ["en"],
    timezone: "Asia/Dubai",
    businessHours: null,
    slotRules: null,
    slaMinutes: 5,
    shadowMode: true,
    managerName: "Sara",
    managerPhone: "+971501112222",
    rrCursor: 0,
    areas: [],
    fixedDemoSlots: false,
    simulatorEnabled: false,
    webhookOverride: false,
    ...fields,
  });
}
