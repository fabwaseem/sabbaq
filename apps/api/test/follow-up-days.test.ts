import { emptyState } from "@sabbaq/core";
import { DEMO_AREAS, DEMO_BUSINESS_HOURS, DEMO_SLOT_RULES } from "@sabbaq/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { fromWorkspace, type ResolvedWorkspace } from "../src/modules/workspace/tenancy";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const previousMode = process.env.PRODUCT_MODE;

afterEach(() => {
  vi.useRealTimers();
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

describe("automated follow-ups", () => {
  it("sends a free-form day-1 note inside the window, then does not send it again", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = memoryDb();
    const sends = { text: [] as string[], templates: [] as string[] };
    db.add(openLead("c-day1", "Noura"));
    const desk = deskFor(db, sends, { followUpsEnabled: true, shadowMode: false });
    const at = new Date("2026-10-21T15:00:00Z");
    vi.useFakeTimers();
    vi.setSystemTime(at);
    await desk.runSchedulerTick(at);
    expect(sends.text).toEqual([
      "Hello Noura, just checking in. We can continue whenever you are ready. Reply here if you would like to continue.",
    ]);
    expect(sends.templates).toEqual([]);
    expect(db.conversations[0]?.followUp1At).toEqual(new Date("2026-10-21T15:00:00Z"));
    await desk.runSchedulerTick(new Date("2026-10-21T15:00:00Z"));
    expect(sends.text).toHaveLength(1);
  });

  it("waits through quiet hours and uses the approved template once the window has closed", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = memoryDb();
    const sends = { text: [] as string[], templates: [] as string[] };
    db.add({
      ...openLead("c-quiet", "Huda"),
      firstInboundAt: new Date("2026-10-20T18:30:00Z"),
      firstReplyAt: new Date("2026-10-20T18:35:00Z"),
      lastInboundAt: new Date("2026-10-20T18:30:00Z"),
    });
    const desk = deskFor(db, sends, { followUpsEnabled: true, shadowMode: false });
    await desk.runSchedulerTick(new Date("2026-10-21T17:30:00Z"));
    expect(sends.templates).toEqual([]);
    expect(db.conversations[0]?.followUp1At ?? null).toBeNull();
    await desk.runSchedulerTick(new Date("2026-10-22T04:00:00Z"));
    expect(sends.text).toEqual([]);
    expect(sends.templates).toEqual(["lead_followup_v2"]);
    expect(db.messages[0]?.body).toContain("Huda");
    expect(db.conversations[0]?.followUp1At).toEqual(new Date("2026-10-22T04:00:00Z"));
  });

  it("sends only the latest due day and claims the earlier ones", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = memoryDb();
    const sends = { text: [] as string[], templates: [] as string[] };
    const opened = new Date("2026-10-13T05:00:00Z");
    db.add({
      ...openLead("c-week", "Omar"),
      createdAt: opened,
      firstInboundAt: opened,
      firstReplyAt: new Date(opened.getTime() + 5 * 60 * 1000),
      lastInboundAt: opened,
    });
    const desk = deskFor(db, sends, { followUpsEnabled: true, shadowMode: false });
    await desk.runSchedulerTick(new Date("2026-10-20T05:00:00Z"));
    expect(sends.templates).toEqual(["lead_followup_v2"]);
    expect(sends.text).toEqual([]);
    expect(db.conversations[0]).toMatchObject({
      followUp1At: new Date("2026-10-20T05:00:00Z"),
      followUp3At: new Date("2026-10-20T05:00:00Z"),
      followUp7At: new Date("2026-10-20T05:00:00Z"),
    });
  });

  it("uses the template on day 3 even while the service window is open", async () => {
    process.env.PRODUCT_MODE = "1";
    const now = new Date("2026-10-23T16:00:00Z");
    const db = memoryDb();
    const sends = { text: [] as string[], templates: [] as string[] };
    db.add({
      ...openLead("c-day3", "Noura"),
      firstInboundAt: new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000),
      firstReplyAt: new Date(now.getTime() - 30 * 60 * 1000),
      lastInboundAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      followUp1At: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
    });
    const desk = deskFor(db, sends, { followUpsEnabled: true, shadowMode: false });
    await desk.runSchedulerTick(now);
    expect(sends.text).toEqual([]);
    expect(sends.templates).toEqual(["lead_followup_v2"]);
  });

  it("stops on reply, opt-out, handoff, and a closed lead", async () => {
    process.env.PRODUCT_MODE = "1";
    const now = new Date("2026-10-21T15:00:00Z");
    const db = memoryDb();
    const sends = { text: [] as string[], templates: [] as string[] };
    const opted = emptyState();
    opted.optedOut = true;
    const held = emptyState();
    held.humanHeld = true;
    db.add({ ...openLead("c-reply", "A"), lastInboundAt: new Date("2026-10-20T18:00:00Z") });
    db.add({ ...openLead("c-opt", "B"), state: opted });
    db.add({ ...openLead("c-held", "C"), state: held });
    db.add({ ...openLead("c-hand", "D"), status: "handed_off" });
    db.add({ ...openLead("c-lost", "E"), status: "lost" });
    db.add({ ...openLead("c-closed", "F"), status: "closed" });
    const desk = deskFor(db, sends, { followUpsEnabled: true, shadowMode: false });
    await desk.runSchedulerTick(now);
    expect(sends.text).toEqual([]);
    expect(sends.templates).toEqual([]);
    expect(db.conversations.every((row) => row.followUpsStopped === true)).toBe(true);
  });

  it("leaves the claim clear when WhatsApp cannot send, and skips a workspace that turned follow-ups off", async () => {
    process.env.PRODUCT_MODE = "1";
    const failed = memoryDb();
    failed.add(openLead("c-fail", "Noura"));
    const failSends = { text: [] as string[], templates: [] as string[] };
    const failDesk = deskFor(failed, failSends, { followUpsEnabled: true, shadowMode: false }, { connected: false });
    await failDesk.runSchedulerTick(new Date("2026-10-21T15:00:00Z"));
    expect(failed.conversations[0]?.followUp1At ?? null).toBeNull();
    expect(failed.messages.some((row) => row.status === "not_sent")).toBe(true);

    const off = memoryDb();
    off.add(openLead("c-off", "Noura", "ws-off"));
    const offSends = { text: [] as string[], templates: [] as string[] };
    const offDesk = deskFor(off, offSends, { followUpsEnabled: false, shadowMode: false });
    await offDesk.runSchedulerTick(new Date("2026-10-21T15:00:00Z"));
    expect(offSends.text).toEqual([]);
    expect(off.conversations[0]?.followUp1At ?? null).toBeNull();
    expect(off.conversations[0]?.followUpsStopped).toBe(false);
  });

  it("drafts in shadow mode and does nothing in demo mode", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = memoryDb();
    const sends = { text: [] as string[], templates: [] as string[] };
    db.add(openLead("c-shadow", "Noura"));
    const desk = deskFor(db, sends, { followUpsEnabled: true, shadowMode: true });
    await desk.runSchedulerTick(new Date("2026-10-21T15:00:00Z"));
    expect(sends.text).toEqual([]);
    expect(db.messages.map((row) => row.status)).toEqual(["draft"]);
    expect(String(db.messages[0]?.body)).toContain("just checking in");

    delete process.env.PRODUCT_MODE;
    const demo = memoryDb();
    demo.add(openLead("c-demo", "Noura"));
    const demoSends = { text: [] as string[], templates: [] as string[] };
    const demoDesk = deskFor(demo, demoSends, { followUpsEnabled: true, shadowMode: false });
    await demoDesk.runSchedulerTick(new Date("2026-10-21T15:00:00Z"));
    expect(demo.finds).toBe(0);
    expect(demoSends.text).toEqual([]);
  });

  it("does not backfill a lead created before deploy or older than 8 days", async () => {
    process.env.PRODUCT_MODE = "1";
    const now = new Date("2026-10-20T05:00:00Z");
    const db = memoryDb();
    const sends = { text: [] as string[], templates: [] as string[] };
    const due = new Date("2026-10-13T05:00:00Z");
    db.add({
      ...openLead("c-before-deploy", "Omar"),
      createdAt: new Date("2026-10-01T05:00:00Z"),
      firstInboundAt: due,
      firstReplyAt: new Date(due.getTime() + 5 * 60 * 1000),
      lastInboundAt: due,
    });
    db.add({
      ...openLead("c-aged", "Huda"),
      createdAt: new Date("2026-10-11T04:00:00Z"),
      firstInboundAt: new Date("2026-10-11T05:00:00Z"),
      firstReplyAt: new Date("2026-10-11T05:05:00Z"),
      lastInboundAt: new Date("2026-10-11T05:00:00Z"),
    });
    const desk = deskFor(db, sends, { followUpsEnabled: true, shadowMode: false });
    await desk.runSchedulerTick(now);
    expect(sends.text).toEqual([]);
    expect(sends.templates).toEqual([]);
    expect(db.conversations.map((row) => row.followUp1At ?? null)).toEqual([null, null]);
    expect(db.conversations.map((row) => row.followUp7At ?? null)).toEqual([null, null]);
  });

  it("treats a missing follow-up toggle as on", () => {
    expect(fromWorkspace(workspaceRow(undefined)).followUpsEnabled).toBe(true);
    expect(fromWorkspace(workspaceRow(false)).followUpsEnabled).toBe(false);
    expect(fromWorkspace(workspaceRow(true)).followUpsEnabled).toBe(true);
  });
});

function openLead(id: string, leadName: string, workspaceId = "ws-1") {
  return {
    id,
    workspaceId,
    leadPhone: "+971500000001",
    leadName,
    channel: "whatsapp",
    language: "en",
    status: "qualifying",
    state: emptyState(),
    systemThread: false,
    isTest: false,
    followUpsStopped: false,
    createdAt: new Date("2026-10-20T16:00:00Z"),
    followUp1At: null,
    followUp3At: null,
    followUp7At: null,
    firstInboundAt: new Date("2026-10-20T16:00:00Z"),
    firstReplyAt: new Date("2026-10-20T16:05:00Z"),
    lastInboundAt: new Date("2026-10-20T16:00:00Z"),
    handedOffAt: null,
  };
}

function workspaceRow(followUpsEnabled: boolean | undefined) {
  return {
    id: "ws-1",
    slug: "north",
    name: "North",
    brandName: "North",
    languages: ["en", "ar"],
    timezone: "Asia/Dubai",
    businessHours: DEMO_BUSINESS_HOURS,
    slotRules: DEMO_SLOT_RULES,
    slaMinutes: 5,
    shadowMode: false,
    managerName: "M",
    managerPhone: "+971500000099",
    rrCursor: 0,
    areas: DEMO_AREAS,
    fixedDemoSlots: false,
    simulatorEnabled: false,
    webhookOverride: false,
    followUpsEnabled,
  };
}

type Row = Record<string, unknown>;

function same(left: unknown, right: unknown): boolean {
  if (left instanceof Date && right instanceof Date) return left.getTime() === right.getTime();
  return left === right;
}

function matches(row: Row, where: unknown): boolean {
  if (!where || typeof where !== "object") return true;
  for (const [key, value] of Object.entries(where as Row)) {
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const cond = value as { not?: unknown; gte?: unknown };
      if ("not" in cond) {
        if (same(row[key] ?? null, cond.not)) return false;
        continue;
      }
      if ("gte" in cond) {
        const current = row[key];
        const time = current instanceof Date ? current.getTime() : NaN;
        const floor = cond.gte instanceof Date ? cond.gte.getTime() : NaN;
        if (Number.isNaN(time) || Number.isNaN(floor) || time < floor) return false;
        continue;
      }
    }
    if (value === null) {
      if (row[key] != null) return false;
      continue;
    }
    if (!same(row[key], value)) return false;
  }
  return true;
}

function memoryDb() {
  const conversations: Row[] = [];
  const messages: Row[] = [];
  const db = {
    conversations,
    messages,
    finds: 0,
    add(row: Row) {
      conversations.push({ ...row });
    },
    conversation: {
      findUnique: async ({ where }: { where?: Row }) => conversations.find((row) => matches(row, where)) ?? null,
      findMany: async ({ where }: { where?: unknown }) => {
        db.finds += 1;
        return conversations.filter((row) => matches(row, where));
      },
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
      create: async ({ data }: { data: Row }) => {
        const row = { id: `msg-${messages.length + 1}`, ...data };
        messages.push(row);
        return row;
      },
      findMany: async () => messages,
      findFirst: async () => null,
      findUnique: async () => null,
    },
    listing: {
      findMany: async () => [],
    },
  };
  return db;
}

function deskFor(
  db: ReturnType<typeof memoryDb>,
  sends: { text: string[]; templates: string[] },
  settings: { followUpsEnabled: boolean; shadowMode: boolean },
  options: { connected?: boolean } = {},
) {
  const whatsapp = {
    sendOutbound: async (_ctx: unknown, _phone: string, outbound: { text: string }) => {
      sends.text.push(outbound.text);
      return "wa-text";
    },
    sendTemplate: async (_ctx: unknown, _phone: string, name: string) => {
      sends.templates.push(name);
      return "wa-template";
    },
  };
  const onboarding = {
    context: async () =>
      options.connected === false
        ? null
        : { brokerageId: "ws-1", phoneNumberId: "pn", accessToken: "token", label: "line" },
    approvedTemplate: async () => true,
  };
  const desk = new DeskService(
    db as unknown as PrismaService,
    whatsapp as unknown as WhatsAppService,
    new GeminiService(),
    onboarding as unknown as OnboardingService,
  );
  const resolved = {
    id: "ws-1",
    followUpsEnabled: settings.followUpsEnabled,
    shadowMode: settings.shadowMode,
  } as ResolvedWorkspace;
  desk.runSlaCheck = async () => ({ alerts: 0 });
  desk.runTokenHealth = async () => ({ checked: false });
  desk.runBillingJobs = async () => ({ trialsExpired: 0, usageNotices: 0, lifecycleMails: 0, overageCharged: 0 });
  desk.getSettings = async () => resolved;
  return desk;
}
