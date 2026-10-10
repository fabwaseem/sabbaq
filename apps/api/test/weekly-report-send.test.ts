import { afterEach, describe, expect, it } from "vitest";
import { DEMO_AREAS, DEMO_BUSINESS_HOURS, DEMO_SLOT_RULES, WEEKLY_REPORT_ACTOR } from "@sabbaq/core";
import { DeskService } from "../src/desk.service";
import { GeminiService } from "../src/gemini";
import type { OnboardingService } from "../src/onboarding";
import type { PrismaService } from "../src/prisma.service";
import type { WhatsAppService } from "../src/whatsapp";
import { runScopedOperation, type QueryArgs } from "../src/workspace-scope";

const previousMode = process.env.PRODUCT_MODE;
const previousKey = process.env.RESEND_API_KEY;
const previousFrom = process.env.EMAIL_FROM;
const monday = new Date("2026-10-12T05:00:00.000Z");
const inWeek = new Date("2026-10-07T08:00:00.000Z");

afterEach(() => {
  restore("PRODUCT_MODE", previousMode);
  restore("RESEND_API_KEY", previousKey);
  restore("EMAIL_FROM", previousFrom);
});

function restore(name: "PRODUCT_MODE" | "RESEND_API_KEY" | "EMAIL_FROM", value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe("automatic weekly report", () => {
  it("sends once per workspace-week in product mode and skips a workspace with no recipient", async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "reports@getsabbaq.com";
    const claims: Array<{ workspaceId: string; week: string; actorEmail: string }> = [];
    const prisma = {
      workspace: {
        findMany: async () => [
          { id: "ws-1", mailLocale: "ar", reportRecipients: [{ name: "Ada", contact: "ada@getsabbaq.com", weekday: 1, time: "09:00" }] },
          { id: "ws-2", mailLocale: "en", reportRecipients: [{ name: "No mail", contact: "0500000000", weekday: 1, time: "09:00" }] },
        ],
      },
      reportSend: {
        findFirst: async (args: { where: { workspaceId: string; week: string; actorEmail: string } }) =>
          claims.find(
            (row) =>
              row.workspaceId === args.where.workspaceId &&
              row.week === args.where.week &&
              row.actorEmail === args.where.actorEmail,
          ) ?? null,
        create: async (args: { data: { workspaceId: string; week: string; actorEmail: string } }) => {
          if (claims.some((row) => row.workspaceId === args.data.workspaceId && row.week === args.data.week && row.actorEmail === args.data.actorEmail)) {
            const error = new Error("unique") as Error & { code: string };
            error.code = "P2002";
            throw error;
          }
          claims.push(args.data);
          return args.data;
        },
        deleteMany: async () => ({ count: 0 }),
      },
    };
    const desk = new DeskService(
      prisma as unknown as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      {} as OnboardingService,
    );
    desk.weeklyReport = async () =>
      ({
        week: "2026-W41",
        leads: { numerator: 4, denominator: 4 },
        medianFirstReply: { numerator: 60_000, denominator: 4, unanswered: false },
        underFiveMinPct: 50,
        handoffs: { numerator: 1, denominator: 4 },
        viewingsRequested: { numerator: 1, denominator: 4 },
        viewingsConfirmed: { numerator: 0, denominator: 4 },
        recovered: { numerator: 4, denominator: 4 },
      }) as never;
    const original = globalThis.fetch;
    globalThis.fetch = (async () => new Response("{}", { status: 200 })) as typeof fetch;
    try {
      const first = await desk.sendDueWeeklyReports(monday);
      expect(first.sent).toBe(1);
      expect(first.week).toBe("2026-W41");
      expect(claims).toEqual([{ workspaceId: "ws-1", week: "2026-W41", actorEmail: WEEKLY_REPORT_ACTOR }]);
      const second = await desk.sendDueWeeklyReports(monday);
      expect(second.sent).toBe(0);
      expect(claims).toHaveLength(1);

      delete process.env.PRODUCT_MODE;
      const demo = await desk.sendDueWeeklyReports(monday);
      expect(demo.sent).toBe(0);
      expect(claims).toHaveLength(1);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("does not throw or claim a week when Resend or the from address is unset", async () => {
    process.env.PRODUCT_MODE = "1";
    const cases: Array<{ key?: string; from?: string }> = [{}, { key: "re_test" }, { from: "reports@getsabbaq.com" }, { key: " ", from: " " }];
    for (const item of cases) {
      if (item.key === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = item.key;
      if (item.from === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = item.from;
      const claims: Array<{ workspaceId: string; week: string; actorEmail: string }> = [];
      const desk = claimDesk(claims);
      const original = globalThis.fetch;
      let called = 0;
      globalThis.fetch = (async () => {
        called += 1;
        throw new Error("Resend was called");
      }) as typeof fetch;
      try {
        await expect(desk.sendDueWeeklyReports(monday)).resolves.toEqual({ sent: 0, week: "2026-W41" });
      } finally {
        globalThis.fetch = original;
      }
      expect(called).toBe(0);
      expect(claims).toEqual([]);
    }
  });

  it("sends each workspace through the real Prisma scope and keeps the other workspace's leads out", async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.RESEND_API_KEY = "test-key";
    process.env.EMAIL_FROM = "reports@getsabbaq.com";
    const db = scopedWeeklyDb();
    db.addLead("ws-a");
    db.addLead("ws-b");
    db.addLead("ws-b");
    db.addLead("ws-b");
    await expect(db.prisma.conversation.findMany()).rejects.toThrow(/Workspace required/);
    const bodies: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
      bodies.push(String(JSON.parse(String(init?.body ?? "{}")).text ?? ""));
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    try {
      const desk = new DeskService(db.prisma, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
      const first = await desk.sendDueWeeklyReports(monday);
      expect(first).toEqual({ sent: 2, week: "2026-W41" });
      expect(bodies).toHaveLength(2);
      expect(bodies.some((text) => text.includes("Leads: 1"))).toBe(true);
      expect(bodies.some((text) => text.includes("Leads: 3"))).toBe(true);
      expect(bodies.some((text) => text.includes("Leads: 4"))).toBe(false);
      const second = await desk.sendDueWeeklyReports(monday);
      expect(second.sent).toBe(0);
      expect(bodies).toHaveLength(2);
    } finally {
      globalThis.fetch = original;
    }
  });
});

function claimDesk(claims: Array<{ workspaceId: string; week: string; actorEmail: string }>) {
  const prisma = {
    workspace: {
      findMany: async () => [
        { id: "ws-1", mailLocale: "ar", reportRecipients: [{ name: "Ada", contact: "ada@getsabbaq.com", weekday: 1, time: "09:00" }] },
      ],
    },
    reportSend: {
      findFirst: async (args: { where: { workspaceId: string; week: string; actorEmail: string } }) =>
        claims.find(
          (row) =>
            row.workspaceId === args.where.workspaceId &&
            row.week === args.where.week &&
            row.actorEmail === args.where.actorEmail,
        ) ?? null,
      create: async (args: { data: { workspaceId: string; week: string; actorEmail: string } }) => {
        claims.push(args.data);
        return args.data;
      },
      deleteMany: async () => ({ count: 0 }),
    },
  };
  return new DeskService(prisma as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
}

function scopedWeeklyDb() {
  const workspaces = [
    workspaceRow("ws-a", "ada@north.example"),
    workspaceRow("ws-b", "b@south.example"),
    workspaceRow("ws-c", "0500000000"),
  ];
  const conversations: Array<Record<string, unknown>> = [];
  const claims: Array<{ workspaceId: string; week: string; actorEmail: string }> = [];

  function matches(row: Record<string, unknown> | undefined, where: unknown): boolean {
    if (!row) return false;
    if (!where || typeof where !== "object") return true;
    const spec = where as Record<string, unknown>;
    if (Array.isArray(spec.AND) && !spec.AND.every((part) => matches(row, part))) return false;
    for (const [key, value] of Object.entries(spec)) {
      if (key === "AND" || key === "OR") continue;
      if (value && typeof value === "object" && !(value instanceof Date)) continue;
      if (row[key] !== value) return false;
    }
    return true;
  }

  function wrap(model: string, delegate: Record<string, (args: QueryArgs) => Promise<unknown>>) {
    const wrapped: Record<string, (args?: QueryArgs) => Promise<unknown>> = {};
    for (const operation of Object.keys(delegate)) {
      wrapped[operation] = (args?: QueryArgs) =>
        runScopedOperation({
          model,
          operation,
          args: args ?? {},
          query: (next) => delegate[operation](next),
          read: async () => null,
        });
    }
    return wrapped;
  }

  const prisma = {
    workspace: wrap("Workspace", {
      findMany: async () => workspaces,
      findUnique: async (args: QueryArgs) => {
        const where = args.where ?? {};
        return workspaces.find((row) => (where.id ? row.id === where.id : row.slug === where.slug)) ?? null;
      },
    }),
    conversation: wrap("Conversation", {
      findMany: async (args: QueryArgs) => conversations.filter((row) => matches(row, args.where)),
    }),
    reportSend: wrap("ReportSend", {
      findFirst: async (args: QueryArgs) => claims.find((row) => matches(row, args.where)) ?? null,
      create: async (args: QueryArgs) => {
        const data = (args.data ?? {}) as { workspaceId: string; week: string; actorEmail: string };
        if (claims.some((row) => row.workspaceId === data.workspaceId && row.week === data.week && row.actorEmail === data.actorEmail)) {
          const error = new Error("unique") as Error & { code: string };
          error.code = "P2002";
          throw error;
        }
        claims.push(data);
        return data;
      },
      deleteMany: async (args: QueryArgs) => {
        const before = claims.length;
        for (let index = claims.length - 1; index >= 0; index -= 1) {
          if (matches(claims[index], args.where)) claims.splice(index, 1);
        }
        return { count: before - claims.length };
      },
    }),
  };

  return {
    prisma: prisma as unknown as PrismaService,
    addLead(workspaceId: string) {
      conversations.push({
        id: `c-${conversations.length + 1}`,
        workspaceId,
        leadPhone: `+9715000000${conversations.length + 1}`,
        leadName: "Noura",
        channel: "whatsapp",
        language: "en",
        status: "new",
        systemThread: false,
        isTest: false,
        createdAt: inWeek,
        firstInboundAt: inWeek,
        firstReplyAt: new Date(inWeek.getTime() + 60_000),
        handedOffAt: null,
        agentAckAt: null,
        slaAlertedAt: null,
        source: null,
        sourceReceivedAt: null,
        qualifiedAt: null,
        state: {},
      });
    },
  };
}

function workspaceRow(id: string, contact: string) {
  return {
    id,
    slug: id,
    name: id,
    brandName: id,
    languages: ["en", "ar"],
    timezone: "Asia/Dubai",
    businessHours: DEMO_BUSINESS_HOURS,
    closedDates: null,
    slotRules: { ...DEMO_SLOT_RULES, fixedDemoSlots: false },
    slaMinutes: 15,
    shadowMode: false,
    shadowForced: false,
    managerName: "Ada",
    managerPhone: "+971500000000",
    rrCursor: 0,
    areas: DEMO_AREAS,
    fixedDemoSlots: false,
    simulatorEnabled: false,
    webhookOverride: false,
    mailLocale: "en",
    reportRecipients: [{ name: "Owner", contact, weekday: 1, time: "09:00" }],
  };
}
