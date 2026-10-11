import { afterEach, describe, expect, it } from "vitest";
import { emptyState } from "@sabbaq/core";
import { CryptoService } from "../src/modules/crypto/crypto.service";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const previousMode = process.env.PRODUCT_MODE;
const previousKey = process.env.DATA_ENCRYPTION_KEY;

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
  if (previousKey === undefined) delete process.env.DATA_ENCRYPTION_KEY;
  else process.env.DATA_ENCRYPTION_KEY = previousKey;
});

describe("scheduler claims", () => {
  it("sends one SLA alert when two ticks claim the same conversation", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = slaDb();
    const sends: string[] = [];
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {
      context: async () => null,
    } as unknown as OnboardingService);
    const first = desk.runSlaCheck();
    const second = desk.runSlaCheck();
    const [a, b] = await Promise.all([first, second]);
    expect(a.alerts + b.alerts).toBe(1);
    for (const row of db.messages) if (row.audience === "manager") sends.push(String(row.body));
    expect(sends).toHaveLength(1);
    expect(db.conversations[0]?.slaAlertedAt).toBeInstanceOf(Date);
  });

  it("clears the SLA claim when the WhatsApp send fails", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = slaDb("whatsapp");
    let attempts = 0;
    const desk = new DeskService(
      db as unknown as PrismaService,
      {
        sendOutbound: async () => {
          attempts += 1;
          throw new Error("send failed");
        },
      } as unknown as WhatsAppService,
      new GeminiService(),
      {
        context: async () => ({ brokerageId: "north", phoneNumberId: "pn", accessToken: "t", label: "n" }),
        markTokenInvalid: async () => undefined,
      } as unknown as OnboardingService,
    );
    const result = await desk.runSlaCheck();
    expect(result.alerts).toBe(0);
    expect(attempts).toBe(1);
    expect(db.conversations[0]?.slaAlertedAt).toBeNull();
    expect(db.stamps).toEqual([expect.any(Date), null]);
  });

  it("runs one tick when two instances take the advisory lock", async () => {
    let held = false;
    let sla = 0;
    const prisma = {
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        let mine = false;
        const tx = {
          $queryRawUnsafe: async () => {
            if (held) return [{ locked: false }];
            held = true;
            mine = true;
            return [{ locked: true }];
          },
        };
        try {
          return await fn(tx);
        } finally {
          if (mine) held = false;
        }
      },
    };
    const desk = new DeskService(
      prisma as unknown as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      { refreshAllTokens: async () => [] } as unknown as OnboardingService,
    );
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    desk.runSlaCheck = async () => {
      sla += 1;
      await gate;
      return { alerts: 0 };
    };
    const first = desk.runSchedulerTick();
    await wait(2);
    const second = desk.runSchedulerTick();
    await second;
    expect(sla).toBe(1);
    release();
    await first;
    expect(sla).toBe(1);
  });

  it("deletes revoked sessions once the cookie would have expired", async () => {
    const calls: unknown[] = [];
    const now = new Date("2026-10-09T12:00:00Z");
    const prisma = {
      revokedSession: {
        deleteMany: async (args: unknown) => {
          calls.push(args);
          return { count: 2 };
        },
      },
    };
    const desk = new DeskService(
      prisma as unknown as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      {} as unknown as OnboardingService,
    );
    await expect(desk.purgeRevokedSessions(now)).resolves.toEqual({ deleted: 2 });
    expect(calls).toEqual([{ where: { expiresAt: { lt: now } } }]);

    const bare = new DeskService(
      {} as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      {} as unknown as OnboardingService,
    );
    await expect(bare.purgeRevokedSessions(now)).resolves.toEqual({ deleted: 0 });
  });

  it("purges expired sessions on a tick that has no transaction helper", async () => {
    const calls: unknown[] = [];
    const prisma = {
      revokedSession: {
        deleteMany: async (args: unknown) => {
          calls.push(args);
          return { count: 1 };
        },
      },
    };
    const desk = new DeskService(
      prisma as unknown as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      {} as unknown as OnboardingService,
    );
    desk.runSlaCheck = async () => ({ alerts: 0 });
    desk.runTokenHealth = async () => ({ checked: false });
    await desk.runSchedulerTick();
    expect(calls).toEqual([{ where: { expiresAt: { lt: expect.any(Date) } } }]);
  });

  it("checks a connection once when two daily claims race, and unclaims when the check throws", async () => {
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    const crypto = new CryptoService();
    const day = new Date().toISOString().slice(0, 10);
    let debugs = 0;
    const shared = connectionDb([
      {
        id: "conn-1",
        workspaceId: "north",
        accessTokenEnc: crypto.encrypt("stored-token"),
        systemUserTokenEnc: null,
        tokenHealthDay: null,
        tokenExpiresAt: null,
        tokenInvalid: false,
        tokenIsValid: true,
      },
    ]);
    const onboarding = new OnboardingService(shared.db as unknown as PrismaService, crypto, {
      debugToken: async () => {
        debugs += 1;
        await wait(1);
        return { isValid: true, expiresAt: null, scopes: "" };
      },
    } as unknown as WhatsAppService);
    await Promise.all([onboarding.refreshAllTokens({ oncePerDay: true }), onboarding.refreshAllTokens({ oncePerDay: true })]);
    expect(debugs).toBe(1);
    expect(shared.connections[0]?.tokenHealthDay).toBe(day);

    shared.connections[0].tokenHealthDay = null;
    const failing = new OnboardingService(shared.db as unknown as PrismaService, crypto, {
      debugToken: async () => {
        throw new Error("debug down");
      },
    } as unknown as WhatsAppService);
    await expect(failing.refreshAllTokens({ oncePerDay: true })).rejects.toThrow("debug down");
    expect(shared.connections[0]?.tokenHealthDay).toBeNull();
  });

  it("releases the daily token claim when the manager alert is not sent", async () => {
    process.env.PRODUCT_MODE = "1";
    const released: string[] = [];
    const db = alertDb();
    const desk = new DeskService(
      db as unknown as PrismaService,
      {
        sendOutbound: async () => {
          throw new Error("send failed");
        },
      } as unknown as WhatsAppService,
      new GeminiService(),
      {
        refreshAllTokens: async () => [
          { workspaceId: "north", health: "expiring", managerPhone: "+971500000099", brandName: "North" },
        ],
        releaseTokenHealthClaim: async (workspaceId: string) => {
          released.push(workspaceId);
        },
        context: async () => ({ brokerageId: "north", phoneNumberId: "pn", accessToken: "t", label: "n" }),
        markTokenInvalid: async () => undefined,
      } as unknown as OnboardingService,
    );
    const result = await desk.runTokenHealth();
    expect(result).toEqual({ checked: true, alerts: 1, reminders: 0 });
    expect(released).toEqual(["north"]);
  });
});

function wait(ticks: number) {
  let chain = Promise.resolve();
  for (let i = 0; i < ticks; i += 1) chain = chain.then(() => undefined);
  return chain;
}

function workspaceRow() {
  return {
    id: "north",
    slug: "north",
    name: "North",
    brandName: "North",
    languages: ["en", "ar"],
    timezone: "Asia/Dubai",
    businessHours: {
      sun: null,
      mon: { open: "09:00", close: "18:00" },
      tue: { open: "09:00", close: "18:00" },
      wed: { open: "09:00", close: "18:00" },
      thu: { open: "09:00", close: "18:00" },
      fri: null,
      sat: null,
    },
    slotRules: { slotMinutes: 60, minNoticeMinutes: 60, maxDaysAhead: 1, maxOffered: 1, fixedDemoSlots: false },
    slaMinutes: 10,
    shadowMode: true,
    managerName: "Hana",
    managerPhone: "+971500000099",
    areas: [],
    fixedDemoSlots: false,
    simulatorEnabled: false,
    webhookOverride: false,
  };
}

function slaDb(channel: "simulator" | "whatsapp" = "simulator") {
  const workspace = workspaceRow();
  const conversations: Array<Record<string, unknown>> = [
    {
      id: "conv-1",
      workspaceId: "north",
      leadPhone: "+971501112233",
      channel,
      state: { ...emptyState(), status: "handed_off" },
      handedOffAt: new Date(Date.now() - 20 * 60_000),
      agentAckAt: null,
      slaAlertedAt: null,
      status: "handed_off",
    },
  ];
  const messages: Array<Record<string, unknown>> = [];
  const stamps: Array<Date | null> = [];
  const db = {
    conversations,
    messages,
    stamps,
    workspace: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) =>
        (where.id ? where.id === workspace.id : where.slug === workspace.slug) ? workspace : null,
      findMany: async () => [{ id: workspace.id }],
    },
    conversation: {
      findMany: async () =>
        conversations
          .filter((row) => row.handedOffAt && !row.agentAckAt && row.slaAlertedAt == null)
          .map((row) => ({ ...row, assignedAgent: null })),
      findUnique: async ({ where }: { where: { id?: string; workspaceId_leadPhone?: { workspaceId: string; leadPhone: string } } }) => {
        if (where.workspaceId_leadPhone) {
          const key = where.workspaceId_leadPhone;
          return conversations.find((row) => row.workspaceId === key.workspaceId && row.leadPhone === key.leadPhone) ?? null;
        }
        return conversations.find((row) => row.id === where.id) ?? null;
      },
      updateMany: async ({ where, data }: { where: { id?: string; slaAlertedAt?: null }; data: { slaAlertedAt: Date | null } }) => {
        const row = conversations.find((item) => item.id === where.id);
        if (!row) return { count: 0 };
        if (where.slaAlertedAt === null && row.slaAlertedAt != null) return { count: 0 };
        row.slaAlertedAt = data.slaAlertedAt;
        stamps.push(data.slaAlertedAt);
        return { count: 1 };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: "conv-new", ...data };
        conversations.push(row);
        return row;
      },
    },
    message: {
      findUnique: async () => null,
      findFirst: async () => ({ createdAt: new Date() }),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `msg-${messages.length + 1}`, ...data };
        messages.push(row);
        return row;
      },
    },
    costEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => data,
    },
  };
  return db;
}

function alertDb() {
  const workspace = workspaceRow();
  const conversations: Array<Record<string, unknown>> = [];
  return {
    workspace: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) =>
        (where.id ? where.id === workspace.id : where.slug === workspace.slug) ? workspace : null,
      findMany: async () => [{ id: workspace.id }],
    },
    conversation: {
      findUnique: async ({ where }: { where: { id?: string; workspaceId_leadPhone?: { workspaceId: string; leadPhone: string } } }) => {
        if (where.workspaceId_leadPhone) {
          const key = where.workspaceId_leadPhone;
          return conversations.find((row) => row.workspaceId === key.workspaceId && row.leadPhone === key.leadPhone) ?? null;
        }
        return conversations.find((row) => row.id === where.id) ?? null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `conv-${conversations.length + 1}`, slaAlertedAt: null, ...data };
        conversations.push(row);
        return row;
      },
    },
    message: {
      findUnique: async () => null,
      findFirst: async () => ({ createdAt: new Date() }),
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "msg", ...data }),
    },
    costEvent: { create: async () => ({}) },
  };
}

function connectionDb(connections: Array<Record<string, unknown>>) {
  const day = () => new Date().toISOString().slice(0, 10);
  const db = {
    whatsAppConnection: {
      findMany: async ({ where }: { where?: { workspaceId?: string } } = {}) =>
        connections.filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId).map((row) => ({ ...row })),
      findUnique: async ({ where }: { where: { id?: string; workspaceId?: string } }) =>
        connections.find((row) => (where.id ? row.id === where.id : row.workspaceId === where.workspaceId)) ?? null,
      update: async ({ where, data }: { where: { id?: string; workspaceId?: string }; data: Record<string, unknown> }) => {
        const row = connections.find((item) => (where.id ? item.id === where.id : item.workspaceId === where.workspaceId));
        if (!row) throw new Error("missing connection");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id?: string; workspaceId?: string; tokenHealthDay?: string; OR?: unknown[] };
        data: Record<string, unknown>;
      }) => {
        const matched = connections.filter((row) => {
          if (where.id && row.id !== where.id) return false;
          if (where.workspaceId && row.workspaceId !== where.workspaceId) return false;
          if (Array.isArray(where.OR)) {
            const open = row.tokenHealthDay == null || row.tokenHealthDay !== day();
            if (!open) return false;
          }
          if (typeof where.tokenHealthDay === "string" && row.tokenHealthDay !== where.tokenHealthDay) return false;
          return true;
        });
        for (const row of matched) Object.assign(row, data);
        return { count: matched.length };
      },
    },
    workspace: { findUnique: async () => ({ id: "north", managerPhone: "+971500000099", brandName: "North" }) },
  };
  return { db, connections };
}
