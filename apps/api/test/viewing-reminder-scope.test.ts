import { afterEach, describe, expect, it } from "vitest";
import { DEMO_AREAS, DEMO_BUSINESS_HOURS, DEMO_SLOT_RULES, SEED_AGENTS, SEED_LISTINGS, emptyState, viewingReminderAt } from "@sabbaq/core";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";
import { runScopedOperation, withWorkspace, type QueryArgs } from "../src/modules/workspace/workspace-scope";

const previousMode = process.env.PRODUCT_MODE;
const WORKSPACE_ID = "ws-north";

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

describe("viewing reminders under product scope", () => {
  it("sends a reminder through the real tenant guard", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = scopedDb();
    const startsAt = "2026-10-10T11:00:00+04:00";
    db.add({
      id: "c-send",
      leadName: "Noura",
      startsAt,
      viewingConfirmedAt: new Date("2026-10-08T06:00:00Z"),
    });
    await expect(db.prisma.conversation.findUnique({ where: { id: "c-send" } })).rejects.toThrow(/Workspace required/);
    const desk = deskFor(db.prisma);
    const daytime = new Date("2026-10-08T06:00:00Z");
    const sent = await desk.sendScheduledViewingReminder("c-send", startsAt, daytime);
    expect(sent.status).toBe("sent");
    expect(sent.body).toContain("Noura");
    expect(sent.body).toContain("Layla Hassan");
    expect(sent.body).toContain("2 bed in Palm Vista Tower");
    expect(sent.body).toContain("Saturday 10 October at 11:00");
    expect(sent.body).not.toBe("viewing reminder");
    expect(db.messages.some((message) => message.status === "sent" && message.body === sent.body)).toBe(true);
    const again = await desk.sendScheduledViewingReminder("c-send", startsAt, daytime);
    expect(again.status).toBe("skipped");
    expect(db.messages.filter((message) => message.body === sent.body)).toHaveLength(1);
  });

  it("schedules on confirm only in product mode and the tick sends an unclaimed due reminder", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = scopedDb();
    const later = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    const day = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dubai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(later);
    const startsAt = `${day}T11:00:00+04:00`;
    db.add({
      id: "c-confirm",
      leadName: "Noura",
      startsAt,
      status: "pending",
      viewingConfirmedAt: null,
    });
    const desk = deskFor(db.prisma);
    const scheduled: Array<{ id: string; startsAt: string; at: string }> = [];
    desk.setViewingReminderScheduler(async (id, when, at) => {
      scheduled.push({ id, startsAt: when, at: at.toISOString() });
    });
    const confirmed = await withWorkspace(WORKSPACE_ID, async () => await desk.agentAction("c-confirm", "confirm", WORKSPACE_ID));
    const confirmedAt = confirmed && "viewingConfirmedAt" in confirmed ? confirmed.viewingConfirmedAt : null;
    const at = viewingReminderAt(startsAt, confirmedAt instanceof Date ? confirmedAt : new Date());
    expect(at).toBeInstanceOf(Date);
    expect(scheduled).toEqual([{ id: "c-confirm", startsAt, at: at?.toISOString() }]);
    await withWorkspace(WORKSPACE_ID, async () => await desk.agentAction("c-confirm", "decline", WORKSPACE_ID));
    expect(scheduled).toHaveLength(1);

    db.add({
      id: "c-due",
      leadName: "Huda",
      startsAt: "2026-10-07T11:00:00+04:00",
      viewingConfirmedAt: new Date("2026-10-05T06:00:00Z"),
    });
    db.add({
      id: "c-started",
      leadName: "Omar",
      startsAt: "2026-10-06T08:00:00+04:00",
      viewingConfirmedAt: new Date("2026-10-04T06:00:00Z"),
    });
    desk.runSlaCheck = async () => ({ alerts: 0 });
    desk.runTokenHealth = async () => ({ checked: false });
    const before = db.messages.length;
    await desk.runSchedulerTick(new Date("2026-10-04T08:00:00Z"));
    expect(db.conversations.find((row) => row.id === "c-started")?.viewingReminderFor ?? null).toBeNull();
    await desk.runSchedulerTick(new Date("2026-10-06T18:00:00Z"));
    expect(db.conversations.find((row) => row.id === "c-started")?.viewingReminderFor ?? null).toBeNull();
    expect(db.messages).toHaveLength(before);
    await desk.runSchedulerTick(new Date("2026-10-06T06:00:00Z"));
    const reminders = db.messages.slice(before).filter((message) => message.audience === "lead" && message.direction === "out");
    expect(reminders).toHaveLength(1);
    expect(String(reminders[0]?.body)).toContain("Wednesday 7 October at 11:00");
    expect(String(reminders[0]?.body)).toContain("Huda");
    await desk.runSchedulerTick(new Date("2026-10-06T06:00:00Z"));
    expect(db.messages.filter((message) => message.audience === "lead" && String(message.body).includes("Wednesday 7 October"))).toHaveLength(1);
    expect(db.conversations.find((row) => row.id === "c-started")?.viewingReminderFor ?? null).toBeNull();
  });

  it("tries a permanent failure once and a transient failure three times across ten ticks", async () => {
    process.env.PRODUCT_MODE = "1";
    const startsAt = "2026-10-07T11:00:00+04:00";
    const confirmedAt = new Date("2026-10-05T06:00:00Z");
    const openAt = new Date("2026-10-06T06:00:00Z");

    const permanent = scopedDb();
    permanent.add({
      id: "c-permanent",
      leadName: "Noura",
      startsAt,
      viewingConfirmedAt: confirmedAt,
      channel: "whatsapp",
      lastInboundAt: new Date(),
    });
    const permanentDesk = tickDesk(permanent.prisma, { sendOutbound: async () => "wa", sendTemplate: async () => "tpl" }, {
      context: async () => null,
      approvedTemplate: async () => true,
    });
    for (let i = 0; i < 10; i++) await permanentDesk.runSchedulerTick(new Date(openAt.getTime() + i * 15_000));
    const permanentLead = permanent.messages.filter((message) => message.audience === "lead");
    const permanentAlerts = permanent.messages.filter((message) => message.audience === "manager");
    expect(permanentLead).toHaveLength(1);
    expect(permanentLead[0]?.status).toBe("not_sent");
    expect(permanentAlerts).toHaveLength(1);
    expect(alertStartsAt(permanentAlerts[0])).toBe(startsAt);
    expect(String(permanentAlerts[0]?.body)).toContain("no_whatsapp_connection");
    expect(outcomeOf(permanent, "c-permanent")).toMatchObject({
      startsAt,
      status: "failed",
      reason: "no_whatsapp_connection",
      attempts: 1,
    });
    expect(permanent.conversations.find((row) => row.id === "c-permanent")?.viewingReminderFor).toBe(startsAt);

    const transientSends: string[] = [];
    const transient = scopedDb();
    transient.add({
      id: "c-transient",
      leadName: "Huda",
      startsAt,
      viewingConfirmedAt: confirmedAt,
      channel: "whatsapp",
      lastInboundAt: new Date(),
    });
    const transientDesk = tickDesk(
      transient.prisma,
      {
        sendOutbound: async () => {
          transientSends.push("send");
          throw new Error("network down");
        },
        sendTemplate: async () => "tpl",
      },
      {
        context: async () => ({ brokerageId: WORKSPACE_ID, phoneNumberId: "pn", accessToken: "token", label: "line" }),
        approvedTemplate: async () => true,
      },
    );
    const transientTicks = [0, 15_000, 30_000, 60_000, 90_000, 2 * 60_000, 2 * 60_000 + 15_000, 12 * 60_000, 12 * 60_000 + 15_000, 12 * 60_000 + 30_000];
    for (const [index, offset] of transientTicks.entries()) {
      await transientDesk.runSchedulerTick(new Date(openAt.getTime() + offset));
      if (index < 7) expect(transient.messages.filter((message) => message.audience === "manager")).toHaveLength(0);
    }
    expect(transientSends).toHaveLength(3);
    expect(transient.messages.filter((message) => message.audience === "lead" && message.status === "not_sent")).toHaveLength(3);
    const transientAlerts = transient.messages.filter((message) => message.audience === "manager");
    expect(transientAlerts).toHaveLength(1);
    expect(alertStartsAt(transientAlerts[0])).toBe(startsAt);
    expect(String(transientAlerts[0]?.body)).toContain("network down");
    expect(outcomeOf(transient, "c-transient")).toMatchObject({ status: "failed", reason: "network down", attempts: 3 });

    let successSends = 0;
    const success = scopedDb();
    success.add({
      id: "c-success",
      leadName: "Layla",
      startsAt,
      viewingConfirmedAt: confirmedAt,
      channel: "whatsapp",
      lastInboundAt: new Date(),
    });
    const successDesk = tickDesk(
      success.prisma,
      {
        sendOutbound: async () => {
          successSends += 1;
          return "wa-1";
        },
        sendTemplate: async () => "tpl",
      },
      {
        context: async () => ({ brokerageId: WORKSPACE_ID, phoneNumberId: "pn", accessToken: "token", label: "line" }),
        approvedTemplate: async () => true,
      },
    );
    for (let i = 0; i < 10; i++) await successDesk.runSchedulerTick(new Date(openAt.getTime() + i * 15_000));
    expect(successSends).toBe(1);
    expect(success.messages.filter((message) => message.audience === "lead" && message.status === "sent")).toHaveLength(1);
    expect(success.messages.filter((message) => message.audience === "manager")).toHaveLength(0);
  });
});

function tickDesk(
  prisma: PrismaService,
  whatsapp: { sendOutbound: (...args: never[]) => Promise<string>; sendTemplate: (...args: never[]) => Promise<string> },
  onboarding: { context: () => Promise<unknown>; approvedTemplate: () => Promise<boolean> },
) {
  const desk = new DeskService(
    prisma,
    whatsapp as unknown as WhatsAppService,
    new GeminiService(),
    onboarding as unknown as OnboardingService,
  );
  desk.runSlaCheck = async () => ({ alerts: 0 });
  desk.runTokenHealth = async () => ({ checked: false });
  return desk;
}

function alertStartsAt(message: Row | undefined): unknown {
  const meta = message?.meta;
  return meta && typeof meta === "object" ? (meta as { viewingStartsAt?: unknown }).viewingStartsAt : null;
}

function outcomeOf(db: ReturnType<typeof scopedDb>, id: string) {
  const state = db.conversations.find((row) => row.id === id)?.state as { viewingReminder?: unknown } | undefined;
  return state?.viewingReminder;
}

function deskFor(prisma: PrismaService) {
  return new DeskService(
    prisma,
    { sendOutbound: async () => "wa", sendTemplate: async () => "tpl" } as unknown as WhatsAppService,
    new GeminiService(),
    {
      context: async () => null,
      approvedTemplate: async () => true,
    } as unknown as OnboardingService,
  );
}

type Row = Record<string, unknown>;

function scopedDb() {
  const workspace: Row = {
    id: WORKSPACE_ID,
    slug: "north",
    name: "North Realty",
    brandName: "North Realty",
    languages: ["en", "ar"],
    timezone: "Asia/Dubai",
    businessHours: DEMO_BUSINESS_HOURS,
    closedDates: null,
    slotRules: { ...DEMO_SLOT_RULES, fixedDemoSlots: false },
    slaMinutes: 10,
    shadowMode: false,
    managerName: "Hana",
    managerPhone: "+971500000099",
    rrCursor: 0,
    areas: DEMO_AREAS,
    fixedDemoSlots: false,
    simulatorEnabled: false,
    webhookOverride: false,
    leadExportUrl: null,
  };
  const agents = SEED_AGENTS.map((agent) => ({ ...agent, workspaceId: WORKSPACE_ID }));
  const listings = SEED_LISTINGS.map((listing) => ({ ...listing, active: true, workspaceId: WORKSPACE_ID }));
  const conversations: Row[] = [];
  const messages: Row[] = [];
  const costs: Row[] = [];

  function matches(row: Row | undefined, where: unknown): boolean {
    if (!row) return false;
    if (!where || typeof where !== "object") return true;
    const spec = where as Record<string, unknown>;
    if (Array.isArray(spec.AND) && !spec.AND.every((part) => matches(row, part))) return false;
    if (Array.isArray(spec.OR) && !spec.OR.some((part) => matches(row, part))) return false;
    for (const [key, value] of Object.entries(spec)) {
      if (key === "AND" || key === "OR") continue;
      if (key === "conversation" && value && typeof value === "object") {
        const owner = conversations.find((item) => item.id === row.conversationId);
        if (!matches(owner, value)) return false;
        continue;
      }
      if (value && typeof value === "object" && !(value instanceof Date)) {
        const cond = value as { not?: unknown; in?: unknown[] };
        if ("not" in cond) {
          const current = row[key] ?? null;
          if (cond.not === null ? current == null : current === cond.not) return false;
          continue;
        }
        if (Array.isArray(cond.in) && !cond.in.includes(row[key])) return false;
        continue;
      }
      const current = value === null ? (row[key] ?? null) : row[key];
      if (current !== value) return false;
    }
    return true;
  }

  function decorate(row: Row | null, args?: { include?: Row; select?: Record<string, boolean> }) {
    if (!row) return null;
    if (args?.select) {
      const picked: Row = {};
      for (const [key, on] of Object.entries(args.select)) if (on) picked[key] = row[key];
      return picked;
    }
    if (!args?.include) return row;
    return {
      ...row,
      assignedAgent: args.include.assignedAgent ? agents.find((agent) => agent.id === row.assignedAgentId) ?? null : undefined,
      messages: args.include.messages ? messages.filter((message) => message.conversationId === row.id) : undefined,
      costs: args.include.costs ? costs.filter((cost) => cost.conversationId === row.id) : [],
    };
  }

  const unscoped = {
    workspace: {
      findUnique: async ({ where }: { where?: Row }) => {
        if (where?.id && where.id !== workspace.id) return null;
        if (where?.slug && where.slug !== workspace.slug) return null;
        return where?.id || where?.slug ? workspace : null;
      },
      findMany: async () => [workspace],
    },
    conversation: {
      findFirst: async (args?: { where?: unknown; include?: Row; select?: Record<string, boolean> }) =>
        decorate(conversations.find((row) => matches(row, args?.where)) ?? null, args),
      findUnique: async (args?: { where?: unknown; include?: Row; select?: Record<string, boolean> }) =>
        decorate(conversations.find((row) => matches(row, args?.where)) ?? null, args),
      findMany: async (args?: { where?: unknown; include?: Row }) =>
        conversations.filter((row) => matches(row, args?.where)).map((row) => decorate(row, args)),
      update: async ({ where, data }: { where: { id?: string }; data: Row }) => {
        const row = conversations.find((item) => item.id === where.id);
        if (!row) throw new Error("missing conversation");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: unknown; data: Row }) => {
        let count = 0;
        for (const row of conversations) {
          if (!matches(row, where)) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      },
    },
    message: {
      findFirst: async (args?: { where?: unknown }) => messages.find((row) => matches(row, args?.where)) ?? null,
      findUnique: async (args?: { where?: unknown }) => messages.find((row) => matches(row, args?.where)) ?? null,
      findMany: async (args?: { where?: unknown }) => messages.filter((row) => matches(row, args?.where)),
      create: async ({ data }: { data: Row }) => {
        const row = { id: `msg-${messages.length + 1}`, createdAt: new Date(), ...data };
        messages.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id?: string }; data: Row }) => {
        const row = messages.find((item) => item.id === where.id);
        if (!row) throw new Error("missing message");
        Object.assign(row, data);
        return row;
      },
    },
    listing: {
      findMany: async (args?: { where?: unknown }) => listings.filter((row) => matches(row, args?.where)),
    },
    costEvent: {
      create: async ({ data }: { data: Row }) => {
        costs.push(data);
        return data;
      },
    },
    agent: {
      findMany: async () => agents,
    },
  };

  const delegates: Record<string, keyof typeof unscoped> = {
    Workspace: "workspace",
    Conversation: "conversation",
    Message: "message",
    Listing: "listing",
    CostEvent: "costEvent",
    Agent: "agent",
  };

  function wrap(model: string, delegate: Record<string, (args: QueryArgs) => Promise<unknown>>) {
    const wrapped: Record<string, (args?: QueryArgs) => Promise<unknown>> = {};
    for (const operation of Object.keys(delegate)) {
      wrapped[operation] = (args?: QueryArgs) =>
        runScopedOperation({
          model,
          operation,
          args: args ?? {},
          query: (next) => delegate[operation](next),
          read: (target, op, readArgs) => {
            const key = delegates[target];
            const fn = key ? unscoped[key][op as "findFirst"] : undefined;
            if (!fn) return Promise.reject(new Error(`Workspace scope could not read ${target}`));
            return fn(readArgs as never);
          },
        });
    }
    return wrapped;
  }

  const prisma = {
    workspace: wrap("Workspace", unscoped.workspace),
    conversation: wrap("Conversation", unscoped.conversation),
    message: wrap("Message", unscoped.message),
    listing: wrap("Listing", unscoped.listing),
    costEvent: wrap("CostEvent", unscoped.costEvent),
    agent: wrap("Agent", unscoped.agent),
  };

  return {
    prisma: prisma as unknown as PrismaService,
    messages,
    conversations,
    add(input: {
      id: string;
      leadName: string;
      startsAt: string;
      viewingConfirmedAt: Date | null;
      status?: "pending" | "confirmed";
      channel?: "simulator" | "whatsapp";
      lastInboundAt?: Date;
    }) {
      const state = emptyState();
      state.agentId = "agent_layla";
      state.agentName = "Layla Hassan";
      state.offeredListingRefs = ["JVC-S-2-01"];
      state.viewing = {
        slotId: "slot:stored",
        labelEn: "stored",
        labelAr: "stored",
        status: input.status ?? "confirmed",
        startsAt: input.startsAt,
      };
      conversations.push({
        id: input.id,
        workspaceId: WORKSPACE_ID,
        leadPhone: `+97150000${conversations.length + 1}`,
        leadName: input.leadName,
        channel: input.channel ?? "simulator",
        language: "en",
        status: input.status === "pending" ? "handed_off" : "viewing_booked",
        assignedAgentId: "agent_layla",
        viewingReminderFor: null,
        viewingConfirmedAt: input.viewingConfirmedAt,
        firstReplyAt: new Date(),
        firstInboundAt: input.lastInboundAt ?? new Date(),
        lastInboundAt: input.lastInboundAt ?? new Date(),
        createdAt: new Date(),
        state,
      });
    },
  };
}
