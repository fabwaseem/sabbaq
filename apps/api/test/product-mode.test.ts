import { ForbiddenException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { SEED_LISTINGS, VIEWING_SLOTS } from "@awwal/core";
import { DeskController } from "../src/desk.controller";
import { DeskService } from "../src/desk.service";
import { GeminiService } from "../src/gemini";
import { OnboardingService } from "../src/onboarding";
import type { PrismaService } from "../src/prisma.service";
import type { WhatsAppService } from "../src/whatsapp";

const envKeys = ["PRODUCT_MODE", "SUPERADMIN_EMAIL", "SUPERADMIN_PASSWORD", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_TOKEN"] as const;
const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]])) as Record<(typeof envKeys)[number], string | undefined>;

afterEach(() => {
  for (const key of envKeys) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
});

describe("PRODUCT_MODE off", () => {
  it("still seeds Meridian, falls back to demo, and serves the simulator and reset", async () => {
    delete process.env.PRODUCT_MODE;
    delete process.env.SUPERADMIN_EMAIL;
    delete process.env.SUPERADMIN_PASSWORD;
    const db = emptyDb();
    const desk = deskOf(db);
    await desk.onModuleInit();
    expect(db.settingsRows[0]?.brokerageName).toBe("Meridian Properties");
    expect(db.agents.length).toBeGreaterThan(0);
    expect(db.listings.some((row) => row.ref === "JVC-S-2-01")).toBe(true);
    expect(db.listings).toHaveLength(SEED_LISTINGS.length);

    expect((await desk.getSettings()).slug).toBe("demo");
    expect((await desk.getSettings("")).id).toBe("demo");
    expect((await desk.getSettings("   ")).id).toBe("demo");
    expect((await desk.simulatorThread("+971551000001")).conversation).toBeNull();
    expect(await desk.resetDemo()).toEqual({ ok: true });
    expect(db.listings.some((row) => row.ref === "JVC-S-2-01")).toBe(true);

    const controller = new DeskController(desk, {} as WhatsAppService);
    expect(controller.session(undefined)).toEqual({ workspaceId: "demo", superadmin: false });
  });
});

describe("PRODUCT_MODE on", () => {
  it("does not seed an empty database and does not fall back to demo", async () => {
    process.env.PRODUCT_MODE = "1";
    delete process.env.SUPERADMIN_EMAIL;
    delete process.env.SUPERADMIN_PASSWORD;
    const db = emptyDb();
    const desk = deskOf(db);
    await desk.onModuleInit();
    await desk.ensureSeed();
    expect(db.settingsRows).toHaveLength(0);
    expect(db.workspaces).toHaveLength(0);
    expect(db.agents).toHaveLength(0);
    expect(db.listings).toHaveLength(0);
    expect(db.users).toHaveLength(0);

    await expect(desk.getSettings()).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(desk.getSettings("")).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(desk.getSettings("   ")).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(desk.getSettings("demo")).rejects.toBeInstanceOf(NotFoundException);
    expect(db.settingsRows).toHaveLength(0);
    expect(db.workspaces).toHaveLength(0);
  });

  it("bootstraps the superadmin onto a blank workspace with no demo numbers", async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.SUPERADMIN_EMAIL = "owner@example.com";
    process.env.SUPERADMIN_PASSWORD = "test-only-password";
    const db = emptyDb();
    const desk = deskOf(db);
    await desk.onModuleInit();
    expect(db.settingsRows).toHaveLength(0);
    expect(db.agents).toHaveLength(0);
    expect(db.listings).toHaveLength(0);
    expect(db.workspaces).toHaveLength(1);
    expect(db.workspaces[0]).toMatchObject({
      slug: "home",
      name: "Home",
      simulatorEnabled: false,
      fixedDemoSlots: false,
      beforeMedianMinutes: 0,
      beforeUnansweredPct: 0,
      beforeSlowPct: 0,
      beforeLeadsPerMonth: 0,
      beforeCostPerLeadAed: 0,
    });
    expect(db.workspaces[0]?.name).not.toBe("Meridian Properties");
    const session = await desk.loginUser("owner@example.com", "test-only-password");
    expect(session).toMatchObject({ email: "owner@example.com", superadmin: true, role: "owner" });
    expect(session?.workspaceId).toBe(db.workspaces[0]?.id);
    expect(session?.workspaceId).not.toBe("demo");
  });

  it("refuses the simulator and reset, and keeps fixed demo slots and leak defaults off", async () => {
    process.env.PRODUCT_MODE = "1";
    delete process.env.SUPERADMIN_EMAIL;
    const db = emptyDb();
    const desk = deskOf(db);
    const controller = new DeskController(desk, {} as WhatsAppService);
    await expect(controller.simulatorInbound("north", { from: "+971501112233", text: "Hi" })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(controller.thread("+971501112233", "north")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.reset("north")).rejects.toBeInstanceOf(ForbiddenException);
    expect(() => controller.session(undefined)).toThrow(UnauthorizedException);
    expect(() => controller.session("   ")).toThrow(UnauthorizedException);
    expect(controller.session("north")).toEqual({ workspaceId: "north", superadmin: false });
    expect(() => desk.connectionStatus(undefined)).toThrow(UnauthorizedException);

    const created = await desk.createWorkspace({ name: "North Legal", slug: "north", brandName: "North Brand" });
    expect(created).toMatchObject({
      beforeMedianMinutes: 0,
      beforeUnansweredPct: 0,
      beforeSlowPct: 0,
      beforeLeadsPerMonth: 0,
      beforeCostPerLeadAed: 0,
      fixedDemoSlots: false,
      simulatorEnabled: false,
    });
    db.workspaces[0].fixedDemoSlots = true;
    db.workspaces[0].slotRules = { ...(db.workspaces[0].slotRules as object), fixedDemoSlots: true };
    const settings = await desk.getSettings("north");
    expect(settings.fixedDemoSlots).toBe(false);
    expect(settings.simulatorEnabled).toBe(false);
    const canned = new Set(VIEWING_SLOTS.map((slot) => slot.id));
    expect(settings.slots.some((slot) => canned.has(slot.id))).toBe(false);
    expect(db.agents).toHaveLength(0);
    expect(db.listings).toHaveLength(0);
  });

  it("does not route the env test number or the env token to demo", async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "pn-env";
    process.env.WHATSAPP_TOKEN = "env-token";
    const desk = new DeskService(
      { whatsAppConnection: { findUnique: async () => null } } as unknown as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      { context: async () => null } as unknown as OnboardingService,
    );
    expect(await desk.workspaceForWebhook("pn-env")).toBeNull();
    expect(await desk.workspaceForWebhook("pn-env", "demo")).toBeNull();

    let envCalls = 0;
    const onboarding = new OnboardingService(
      { whatsAppConnection: { findUnique: async () => null } } as unknown as PrismaService,
      {} as never,
      {
        envContext: () => {
          envCalls += 1;
          return { brokerageId: "env", phoneNumberId: "pn-env", accessToken: "env-token", label: "env" };
        },
      } as unknown as WhatsAppService,
    );
    expect(await onboarding.context("demo")).toBeNull();
    expect(envCalls).toBe(0);

    delete process.env.PRODUCT_MODE;
    expect(await desk.workspaceForWebhook("pn-env")).toBe("demo");
    expect(await onboarding.context("demo")).toMatchObject({ accessToken: "env-token" });
    expect(envCalls).toBe(1);
  });
});

function deskOf(db: ReturnType<typeof emptyDb>) {
  return new DeskService(
    db as unknown as PrismaService,
    {} as WhatsAppService,
    new GeminiService(),
    { context: async () => null } as unknown as OnboardingService,
  );
}

function emptyDb() {
  const settingsRows: Array<Record<string, unknown>> = [];
  const workspaces: Array<Record<string, unknown>> = [];
  const users: Array<Record<string, unknown>> = [];
  const agents: Array<Record<string, unknown>> = [];
  const listings: Array<Record<string, unknown>> = [];
  let seq = 0;
  const next = (prefix: string) => `${prefix}-${++seq}`;

  const api = {
    settingsRows,
    workspaces,
    users,
    agents,
    listings,
    settings: {
      findUnique: async () => settingsRows[0] ?? null,
      findUniqueOrThrow: async () => {
        if (!settingsRows[0]) throw new Error("missing settings");
        return settingsRows[0];
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: 1, ...data };
        settingsRows.push(row);
        return row;
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(settingsRows[0] ?? {}, data);
        return settingsRows[0];
      },
    },
    workspace: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) =>
        workspaces.find((row) => (where.id ? row.id === where.id : row.slug === where.slug)) ?? null,
      findMany: async () => [...workspaces],
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: data.id ?? next("ws"), createdAt: new Date(), ...data };
        workspaces.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = workspaces.find((item) => item.id === where.id);
        if (!row) throw new Error("missing workspace");
        Object.assign(row, data);
        return row;
      },
    },
    user: {
      findUnique: async ({ where }: { where: { email: string } }) => users.find((row) => row.email === where.email) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: next("user"), ...data };
        users.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { email: string }; data: Record<string, unknown> }) => {
        const row = users.find((item) => item.email === where.email);
        if (!row) throw new Error("missing user");
        Object.assign(row, data);
        return row;
      },
    },
    agent: {
      count: async ({ where }: { where?: { workspaceId?: string } } = {}) =>
        agents.filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId).length,
      findMany: async () => [...agents],
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        agents.push(...data);
        return { count: data.length };
      },
      deleteMany: async () => {
        agents.splice(0, agents.length);
        return { count: 0 };
      },
    },
    listing: {
      count: async ({ where }: { where?: { workspaceId?: string } } = {}) =>
        listings.filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId).length,
      findMany: async () => [...listings],
      findFirst: async ({ where }: { where: { workspaceId?: string; ref?: string } }) =>
        listings.find((row) => row.workspaceId === where.workspaceId && row.ref === where.ref) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: next("lst"), active: true, ...data };
        listings.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id?: string; ref?: string }; data: Record<string, unknown> }) => {
        const row = listings.find((item) => (where.id ? item.id === where.id : item.ref === where.ref));
        if (!row) throw new Error("missing listing");
        Object.assign(row, data);
        return row;
      },
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        for (const row of data) listings.push({ id: next("lst"), ...row });
        return { count: data.length };
      },
      deleteMany: async () => {
        listings.splice(0, listings.length);
        return { count: 0 };
      },
    },
    conversation: {
      findUnique: async () => null,
      findMany: async () => [],
      deleteMany: async () => ({ count: 0 }),
    },
    message: {
      deleteMany: async () => ({ count: 0 }),
    },
    costEvent: {
      deleteMany: async () => ({ count: 0 }),
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(api),
  };
  return api;
}
