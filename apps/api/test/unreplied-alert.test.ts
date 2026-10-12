import { afterEach, describe, expect, it } from "vitest";
import { emptyState } from "@sabbaq/core";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const previousMode = process.env.PRODUCT_MODE;

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

describe("unreplied inbound alert", () => {
  it("writes an internal manager alert when the inbound is stored and no reply exists", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = alertDb();
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    await desk.alertUnrepliedInbound("wamid.stored");
    await desk.alertUnrepliedInbound("wamid.stored");
    const alerts = db.messages.filter((row) => row.audience === "manager" && row.status === "internal");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.body).toContain("no reply was sent");
    expect(alerts[0]?.meta).toMatchObject({ reason: "unreplied_inbound", internal: true, source: "engine" });
  });

  it("says the reply may not have been sent when a reply_started row is stored", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = alertDb();
    db.messages.push({
      conversationId: "conv-1",
      audience: "lead",
      direction: "out",
      status: "reply_started",
      createdAt: new Date("2026-10-09T00:02:00.000Z"),
      meta: { source: "ai" },
    });
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    await desk.alertUnrepliedInbound("wamid.stored");
    const alerts = db.messages.filter((row) => row.audience === "manager" && row.status === "internal");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.body).toContain("may not have been sent; please check");
    expect(alerts[0]?.body).not.toContain("no reply was sent");
  });

  it("uses the same caution in Arabic when a reply_started row is stored", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = alertDb({ language: "ar" });
    db.messages.push({
      conversationId: "conv-1",
      audience: "lead",
      direction: "out",
      status: "reply_started",
      createdAt: new Date("2026-10-09T00:02:00.000Z"),
      meta: { source: "ai" },
    });
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    await desk.alertUnrepliedInbound("wamid.stored");
    const alerts = db.messages.filter((row) => row.audience === "manager" && row.status === "internal");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.body).toContain("يرجى التحقق");
    expect(alerts[0]?.body).not.toContain("ولم يُرسل رد");
  });

  it("stays quiet when a live outbound reply was sent after that inbound", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = alertDb();
    db.messages.push({
      conversationId: "conv-1",
      audience: "lead",
      direction: "out",
      status: "sent",
      createdAt: new Date("2026-10-09T00:05:00.000Z"),
      meta: { source: "ai" },
    });
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    await desk.alertUnrepliedInbound("wamid.stored");
    expect(db.messages.filter((row) => row.audience === "manager")).toHaveLength(0);
  });

  it("still alerts when the only lead reply was sent before that inbound", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = alertDb();
    db.messages.push({
      conversationId: "conv-1",
      audience: "lead",
      direction: "out",
      status: "sent",
      createdAt: new Date("2026-10-08T00:00:00.000Z"),
      meta: { source: "ai" },
    });
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    await desk.alertUnrepliedInbound("wamid.stored");
    expect(db.messages.filter((row) => row.audience === "manager" && row.status === "internal")).toHaveLength(1);
  });

  it("skips handed-off and human-mode conversations", async () => {
    process.env.PRODUCT_MODE = "1";
    const handed = alertDb({ handedOffAt: new Date("2026-10-09T00:02:00.000Z") });
    const human = alertDb({ state: { ...emptyState(), agentAcknowledged: true } });
    const handedDesk = new DeskService(handed as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    const humanDesk = new DeskService(human as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    await handedDesk.alertUnrepliedInbound("wamid.stored");
    await humanDesk.alertUnrepliedInbound("wamid.stored");
    expect(handed.messages.filter((row) => row.audience === "manager")).toHaveLength(0);
    expect(human.messages.filter((row) => row.audience === "manager")).toHaveLength(0);
  });
});

function alertDb(conversationPatch: Record<string, unknown> = {}) {
  const inboundAt = new Date("2026-10-09T00:01:00.000Z");
  const messages: Array<Record<string, unknown>> = [
    {
      id: "msg-in",
      conversationId: "conv-1",
      audience: "lead",
      direction: "in",
      status: "received",
      waMessageId: "wamid.stored",
      createdAt: inboundAt,
    },
  ];
  const workspace = {
    id: "north",
    slug: "north",
    name: "North",
    brandName: "North",
    languages: ["en"],
    timezone: "Asia/Dubai",
    businessHours: {},
    slotRules: { slotMinutes: 60, minNoticeMinutes: 60, maxDaysAhead: 1, maxOffered: 1 },
    slaMinutes: 10,
    shadowMode: true,
    managerName: "Hana",
    managerPhone: "+971500000099",
    areas: [],
    fixedDemoSlots: false,
    simulatorEnabled: false,
    webhookOverride: false,
  };
  return {
    messages,
    workspace: {
      findUnique: async () => workspace,
    },
    conversation: {
      findUnique: async () => ({
        id: "conv-1",
        workspaceId: "north",
        leadPhone: "+971501112233",
        language: "en",
        status: "new",
        handedOffAt: null,
        state: emptyState(),
        ...conversationPatch,
      }),
    },
    message: {
      findUnique: async ({ where }: { where: { waMessageId?: string } }) =>
        messages.find((row) => row.waMessageId === where.waMessageId) ?? null,
      findMany: async () => messages.map((row) => ({ ...row })),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `msg-${messages.length + 1}`, ...data };
        messages.push(row);
        return row;
      },
    },
  };
}
