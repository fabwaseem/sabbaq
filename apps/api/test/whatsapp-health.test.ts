import { HttpException } from "@nestjs/common";
import { tokenReminderDue, tokenReminderReset } from "@sabbaq/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CryptoService } from "../src/modules/crypto/crypto.service";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import { tokenExpiryMail } from "../src/modules/mail/mailer";
import { OnboardingService, type TokenReminder } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { ResolvedWorkspace } from "../src/modules/workspace/tenancy";
import { WhatsAppService, WhatsappUnauthorizedError } from "../src/modules/whatsapp/whatsapp";

const DAY = 24 * 60 * 60 * 1000;
const originalFetch = globalThis.fetch;
const envKeys = ["RESEND_API_KEY", "EMAIL_FROM", "APP_ORIGIN"] as const;
const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
  for (const key of envKeys) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
});

describe("token reminder stages", () => {
  it("sends each threshold once and only the nearest one after a gap", () => {
    expect(tokenReminderDue(30, null)).toBeNull();
    expect(tokenReminderDue(15, null)).toBeNull();
    expect(tokenReminderDue(14, null)).toBe(14);
    expect(tokenReminderDue(10, 14)).toBeNull();
    expect(tokenReminderDue(7, 14)).toBe(7);
    expect(tokenReminderDue(7, 7)).toBeNull();
    expect(tokenReminderDue(2, 14)).toBe(3);
    expect(tokenReminderDue(3, 3)).toBeNull();
    expect(tokenReminderDue(-1, 3)).toBeNull();
    expect(tokenReminderDue(-1, null)).toBe(3);
    expect(tokenReminderDue(null, null)).toBeNull();
  });

  it("resets once a fresh token is back outside the first window", () => {
    expect(tokenReminderReset(60, 3)).toBe(true);
    expect(tokenReminderReset(null, 7)).toBe(true);
    expect(tokenReminderReset(10, 14)).toBe(false);
    expect(tokenReminderReset(60, null)).toBe(false);
  });

  it("claims a stage per number and never repeats it", async () => {
    const now = new Date("2026-10-09T08:00:00Z");
    const db = reminderDb([
      { id: "c1", workspaceId: "ws-1", phoneNumberId: "pn-1", displayNumber: "+971 50 111", label: null, tokenExpiresAt: new Date(now.getTime() + 10 * DAY), tokenReminderStage: null, tokenInvalid: false },
      { id: "c2", workspaceId: "ws-2", phoneNumberId: "pn-2", displayNumber: null, label: "Leasing", tokenExpiresAt: new Date(now.getTime() + 60 * DAY), tokenReminderStage: 3, tokenInvalid: false },
      { id: "c3", workspaceId: "ws-3", phoneNumberId: "pn-3", displayNumber: null, label: null, tokenExpiresAt: new Date(now.getTime() + 2 * DAY), tokenReminderStage: null, tokenInvalid: true },
    ]);
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());

    const first = await onboarding.claimTokenReminders(now);
    expect(first).toEqual([{ id: "c1", workspaceId: "ws-1", number: "+971 50 111", daysLeft: 10, stage: 14, previousStage: null }]);
    expect(db.rows.find((row) => row.id === "c2")?.tokenReminderStage).toBeNull();
    expect(await onboarding.claimTokenReminders(now)).toEqual([]);

    const later = await onboarding.claimTokenReminders(new Date(now.getTime() + 4 * DAY));
    expect(later.map((item) => [item.id, item.stage])).toEqual([["c1", 7]]);

    await onboarding.releaseTokenReminder(later[0]);
    expect(db.rows.find((row) => row.id === "c1")?.tokenReminderStage).toBe(14);
  });

  it("emails owners a link to the wizard and keeps the stage only when mail went out", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "desk@example.com";
    process.env.APP_ORIGIN = "https://app.example.com";
    const sent: Array<{ to: string[]; subject: string; text: string }> = [];
    let ok = true;
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return new Response("{}", { status: ok ? 200 : 500 });
    }) as typeof fetch;
    const reminder: TokenReminder = { id: "c1", workspaceId: "ws-1", number: "+971 50 111", daysLeft: 7, stage: 7, previousStage: 14 };
    const onboarding = {
      claimTokenReminders: vi.fn(async () => [reminder]),
      releaseTokenReminder: vi.fn(async () => undefined),
    };
    const prisma = {
      membership: {
        findMany: async () => [{ user: { email: "Owner@Example.com" } }, { user: { email: "owner@example.com" } }],
      },
    };
    const desk = new DeskService(prisma as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), onboarding as unknown as OnboardingService);
    vi.spyOn(desk, "getSettings").mockResolvedValue(settings());

    expect(await desk.runTokenReminders()).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual(["owner@example.com"]);
    expect(sent[0].text).toContain("https://app.example.com/onboarding/whatsapp");
    expect(sent[0].subject).toContain("7 days");
    expect(onboarding.releaseTokenReminder).not.toHaveBeenCalled();

    ok = false;
    expect(await desk.runTokenReminders()).toBe(0);
    expect(onboarding.releaseTokenReminder).toHaveBeenCalledWith(reminder);
  });

  it("words the mail for an expired token", () => {
    const mail = tokenExpiryMail({ brand: "Desk", number: "+971", daysLeft: 0, link: "https://x/onboarding/whatsapp" });
    expect(mail.subject).toContain("stopped sending");
    expect(mail.text).toContain("has expired");
  });
});

describe("test send", () => {
  it("sends the approved template when the window is closed and marks the thread isTest", async () => {
    const harness = testHarness();
    const result = await harness.desk.sendWhatsappTest("ws-1", {});
    expect(result).toMatchObject({ sent: true, via: "template", isTest: true, phoneNumberId: "pn-1" });
    expect(harness.whatsapp.sendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ phoneNumberId: "pn-1" }),
      "+971501112222",
      "lead_followup_v1",
      "en",
      ["Sara", "this test message"],
    );
    expect(harness.whatsapp.sendOutbound).not.toHaveBeenCalled();
    expect(harness.conversations[0]).toMatchObject({ leadPhone: "+971501112222", isTest: true, phoneNumberId: "pn-1" });
    expect(harness.messages[0]).toMatchObject({ direction: "out", kind: "template", waMessageId: "wamid.test", meta: { source: "test_send" } });
  });

  it("sends free text when the manager wrote in during the last day, and marks an existing thread isTest", async () => {
    const harness = testHarness({ lastInbound: new Date(Date.now() - 60_000) });
    harness.conversations.push({ id: "conv-existing", workspaceId: "ws-1", leadPhone: "+971501112222", isTest: false, phoneNumberId: null, language: "en" });
    const result = await harness.desk.sendWhatsappTest("ws-1", {});
    expect(result.via).toBe("text");
    expect(harness.whatsapp.sendOutbound).toHaveBeenCalledWith(expect.anything(), "+971501112222", { text: expect.stringContaining("Test message") });
    expect(harness.conversations).toHaveLength(1);
    expect(harness.conversations[0]).toMatchObject({ isTest: true, phoneNumberId: "pn-1" });
  });

  it("does not send when the token is invalid or expired", async () => {
    for (const tokenStatus of ["invalid", "expired"]) {
      const harness = testHarness({ tokenStatus });
      const error = await failure(() => harness.desk.sendWhatsappTest("ws-1", {}));
      expect(error.getResponse()).toMatchObject({ code: "token_invalid" });
      expect(harness.whatsapp.sendTemplate).not.toHaveBeenCalled();
      expect(harness.whatsapp.sendOutbound).not.toHaveBeenCalled();
      expect(harness.messages).toHaveLength(0);
    }
  });

  it("marks the token invalid when Meta rejects it during the test", async () => {
    const harness = testHarness();
    harness.whatsapp.sendTemplate.mockRejectedValueOnce(new WhatsappUnauthorizedError("ws-1"));
    const error = await failure(() => harness.desk.sendWhatsappTest("ws-1", {}));
    expect(error.getResponse()).toMatchObject({ code: "token_invalid" });
    expect(harness.onboarding.markTokenInvalid).toHaveBeenCalledWith("ws-1", "pn-1");
    expect(harness.messages).toHaveLength(0);
  });

  it("explains what to do when there is no window and no approved template", async () => {
    const harness = testHarness({ approved: false });
    const error = await failure(() => harness.desk.sendWhatsappTest("ws-1", {}));
    expect(error.getResponse()).toMatchObject({ code: "test_needs_window" });
    expect(harness.whatsapp.sendTemplate).not.toHaveBeenCalled();
  });

  it("needs the manager's mobile, a known number, and a pause between tests", async () => {
    const noPhone = testHarness({ managerPhone: "" });
    expect((await failure(() => noPhone.desk.sendWhatsappTest("ws-1", {}))).getResponse()).toMatchObject({ code: "manager_phone_required" });

    const unknown = testHarness();
    expect((await failure(() => unknown.desk.sendWhatsappTest("ws-1", { phoneNumberId: "pn-9" }))).getStatus()).toBe(404);

    const twice = testHarness();
    await twice.desk.sendWhatsappTest("ws-1", {});
    const again = await failure(() => twice.desk.sendWhatsappTest("ws-1", {}));
    expect(again.getStatus()).toBe(429);
    expect(twice.whatsapp.sendTemplate).toHaveBeenCalledTimes(1);
  });
});

type ConnectionRow = {
  id: string;
  workspaceId: string;
  phoneNumberId: string;
  displayNumber: string | null;
  label: string | null;
  tokenExpiresAt: Date | null;
  tokenReminderStage: number | null;
  tokenInvalid: boolean;
};

function reminderDb(rows: ConnectionRow[]) {
  const matches = (row: ConnectionRow, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => {
      if (key === "OR") return (value as Record<string, unknown>[]).some((clause) => matches(row, clause));
      const field = row[key as keyof ConnectionRow];
      if (value && typeof value === "object" && "gt" in value) return typeof field === "number" && field > (value as { gt: number }).gt;
      return field === value;
    });
  return {
    rows,
    whatsAppConnection: {
      findMany: async () => rows.map((row) => ({ ...row })),
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<ConnectionRow> }) => {
        const hit = rows.filter((row) => matches(row, where));
        for (const row of hit) Object.assign(row, data);
        return { count: hit.length };
      },
    },
  };
}

function settings(overrides: Partial<ResolvedWorkspace> = {}): ResolvedWorkspace {
  return {
    id: "ws-1",
    slug: "ws-1",
    legacy: false,
    name: "Desk",
    brokerageName: "Desk Realty",
    managerName: "Sara",
    managerPhone: "+971 50 111 2222",
    ...overrides,
  } as ResolvedWorkspace;
}

function testHarness(options: { tokenStatus?: string; approved?: boolean; lastInbound?: Date | null; managerPhone?: string } = {}) {
  const conversations: Array<Record<string, unknown> & { id: string }> = [];
  const messages: Array<Record<string, unknown>> = [];
  const prisma = {
    conversation: {
      findUnique: async ({ where }: { where: { workspaceId_leadPhone?: { workspaceId: string; leadPhone: string }; id?: string } }) => {
        const key = where.workspaceId_leadPhone;
        return conversations.find((row) => (key ? row.workspaceId === key.workspaceId && row.leadPhone === key.leadPhone : row.id === where.id)) ?? null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `conv-${conversations.length + 1}`, language: "en", ...data };
        conversations.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = conversations.find((item) => item.id === where.id);
        if (!row) throw new Error("missing");
        return Object.assign(row, data);
      },
    },
    message: {
      findFirst: async () => (options.lastInbound ? { createdAt: options.lastInbound } : null),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        messages.push(data);
        return data;
      },
    },
  };
  const ctx = { brokerageId: "ws-1", phoneNumberId: "pn-1", accessToken: "token" };
  const onboarding = {
    status: vi.fn(async () => ({ numbers: [{ phoneNumberId: "pn-1", tokenStatus: options.tokenStatus ?? "ok" }] })),
    context: vi.fn(async () => ctx),
    approvedTemplate: vi.fn(async () => options.approved ?? true),
    markTokenInvalid: vi.fn(async () => undefined),
  };
  const whatsapp = {
    sendOutbound: vi.fn(async () => "wamid.text"),
    sendTemplate: vi.fn(async () => "wamid.test"),
  };
  const desk = new DeskService(
    prisma as unknown as PrismaService,
    whatsapp as unknown as WhatsAppService,
    new GeminiService(),
    onboarding as unknown as OnboardingService,
  );
  vi.spyOn(desk, "getSettings").mockResolvedValue(
    settings(options.managerPhone === undefined ? {} : { managerPhone: options.managerPhone }),
  );
  return { desk, prisma, onboarding, whatsapp, conversations, messages };
}

async function failure(run: () => Promise<unknown>): Promise<HttpException> {
  try {
    await run();
  } catch (error) {
    if (error instanceof HttpException) return error;
    throw error;
  }
  throw new Error("expected the call to fail");
}
