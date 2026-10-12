import { afterEach, describe, expect, it } from "vitest";
import { DEMO_AREAS, DEMO_BUSINESS_HOURS, DEMO_SLOT_RULES, WEEKLY_REPORT_ACTOR } from "@sabbaq/core";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";
import { runScopedOperation, type QueryArgs } from "../src/modules/workspace/workspace-scope";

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
    const claims: WeeklyClaim[] = [];
    const prisma = {
      workspace: {
        findMany: async () => [
          { id: "ws-1", mailLocale: "ar", reportRecipients: [{ name: "Ada", contact: "ada@getsabbaq.com", weekday: 1, time: "09:00" }] },
          { id: "ws-2", mailLocale: "en", reportRecipients: [{ name: "No mail", contact: "0500000000", weekday: 1, time: "09:00" }] },
        ],
      },
      reportSend: schedulerSends(claims),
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
      expect(claims).toEqual([{ workspaceId: "ws-1", week: "2026-W41", actorEmail: WEEKLY_REPORT_ACTOR, recipient: "ada@getsabbaq.com" }]);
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
      const claims: WeeklyClaim[] = [];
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

  it("keeps a recipient that already received the mail when a later one fails", async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "reports@getsabbaq.com";
    const claims: WeeklyClaim[] = [];
    const prisma = {
      workspace: {
        findMany: async () => [
          {
            id: "ws-1",
            mailLocale: "en",
            reportRecipients: [
              { name: "Ada", contact: "ada@getsabbaq.com", weekday: 1, time: "09:00" },
              { name: "Bo", contact: "bo@getsabbaq.com", weekday: 1, time: "09:00" },
            ],
          },
        ],
      },
      reportSend: schedulerSends(claims),
    };
    const desk = new DeskService(prisma as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    desk.weeklyReport = async () => ({ week: "2026-W41", leads: { numerator: 1, denominator: 1 } }) as never;
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      if (calls === 2) throw new Error("smtp down");
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    try {
      await expect(desk.sendDueWeeklyReports(monday)).rejects.toThrow(/smtp down/);
      expect(claims.map((row) => row.recipient)).toEqual(["ada@getsabbaq.com"]);
      const retry = await desk.sendDueWeeklyReports(monday);
      expect(retry.sent).toBe(1);
      expect(claims.map((row) => row.recipient).sort()).toEqual(["ada@getsabbaq.com", "bo@getsabbaq.com"]);
      expect(calls).toBe(3);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("mails the owner after a full live week when no recipient is set, and stays quiet otherwise", async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "reports@getsabbaq.com";
    const claims: WeeklyClaim[] = [];
    const sentTo: string[] = [];
    const prisma = {
      workspace: {
        findMany: async () => [
          { id: "live", mailLocale: "en", reportRecipients: [], liveSince: new Date("2026-10-01T00:00:00.000Z"), reportOwnerFallback: true },
          { id: "partial", mailLocale: "en", reportRecipients: [], liveSince: new Date("2026-10-07T08:00:00.000Z"), reportOwnerFallback: true },
          { id: "off", mailLocale: "en", reportRecipients: [], liveSince: new Date("2026-10-01T00:00:00.000Z"), reportOwnerFallback: false },
        ],
      },
      membership: {
        findMany: async (args: { where: { workspaceId: string } }) =>
          args.where.workspaceId === "off" ? [] : [{ user: { email: `Owner@${args.where.workspaceId}.test` } }],
      },
      reportSend: schedulerSends(claims),
    };
    const desk = new DeskService(prisma as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    desk.weeklyReport = async () => ({ week: "2026-W41", leads: { numerator: 0, denominator: 0 } }) as never;
    const original = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { to?: string[] };
      sentTo.push(body.to?.[0] ?? "");
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    try {
      const first = await desk.sendDueWeeklyReports(monday);
      expect(first.sent).toBe(1);
      expect(sentTo).toEqual(["owner@live.test"]);
      expect(claims.map((row) => row.recipient)).toEqual(["owner@live.test"]);
    } finally {
      globalThis.fetch = original;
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

function claimDesk(claims: WeeklyClaim[]) {
  const prisma = {
    workspace: {
      findMany: async () => [
        { id: "ws-1", mailLocale: "ar", reportRecipients: [{ name: "Ada", contact: "ada@getsabbaq.com", weekday: 1, time: "09:00" }] },
      ],
    },
    reportSend: schedulerSends(claims),
  };
  return new DeskService(prisma as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
}

type WeeklyClaim = { workspaceId: string; week: string; actorEmail: string; recipient: string };

function schedulerSends(claims: WeeklyClaim[]) {
  return {
    findMany: async (args: { where: { workspaceId: string; week: string; actorEmail: string } }) =>
      claims.filter(
        (row) =>
          row.workspaceId === args.where.workspaceId &&
          row.week === args.where.week &&
          row.actorEmail === args.where.actorEmail,
      ),
    create: async (args: { data: WeeklyClaim }) => {
      if (
        claims.some(
          (row) =>
            row.workspaceId === args.data.workspaceId &&
            row.week === args.data.week &&
            row.actorEmail === args.data.actorEmail &&
            row.recipient === args.data.recipient,
        )
      ) {
        const error = new Error("unique") as Error & { code: string };
        error.code = "P2002";
        throw error;
      }
      claims.push(args.data);
      return args.data;
    },
    deleteMany: async (args: { where: { workspaceId: string; week: string; actorEmail: string; recipient?: string } }) => {
      const before = claims.length;
      for (let index = claims.length - 1; index >= 0; index -= 1) {
        const row = claims[index];
        if (!row) continue;
        if (row.workspaceId !== args.where.workspaceId || row.week !== args.where.week || row.actorEmail !== args.where.actorEmail) continue;
        if (args.where.recipient !== undefined && row.recipient !== args.where.recipient) continue;
        claims.splice(index, 1);
      }
      return { count: before - claims.length };
    },
  };
}

function scopedWeeklyDb() {
  const workspaces = [
    workspaceRow("ws-a", "ada@north.example"),
    workspaceRow("ws-b", "b@south.example"),
    workspaceRow("ws-c", "0500000000"),
  ];
  const conversations: Array<Record<string, unknown>> = [];
  const claims: WeeklyClaim[] = [];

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
      findMany: async (args: QueryArgs) => claims.filter((row) => matches(row, args.where)),
      create: async (args: QueryArgs) => {
        const data = (args.data ?? {}) as WeeklyClaim;
        if (
          claims.some(
            (row) =>
              row.workspaceId === data.workspaceId &&
              row.week === data.week &&
              row.actorEmail === data.actorEmail &&
              row.recipient === data.recipient,
          )
        ) {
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
