import { afterEach, describe, expect, it } from "vitest";
import { emptyState } from "@sabbaq/core";
import { DeskService } from "../src/desk.service";
import { GeminiService } from "../src/gemini";
import type { OnboardingService } from "../src/onboarding";
import type { PrismaService } from "../src/prisma.service";
import type { WhatsAppService } from "../src/whatsapp";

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

  it("stays quiet when a live outbound reply is already stored", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = alertDb();
    db.messages.push({
      conversationId: "conv-1",
      audience: "lead",
      direction: "out",
      status: "sent",
      meta: { source: "ai" },
    });
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    await desk.alertUnrepliedInbound("wamid.stored");
    expect(db.messages.filter((row) => row.audience === "manager")).toHaveLength(0);
  });
});

function alertDb() {
  const messages: Array<Record<string, unknown>> = [
    {
      id: "msg-in",
      conversationId: "conv-1",
      audience: "lead",
      direction: "in",
      status: "received",
      waMessageId: "wamid.stored",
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
        state: emptyState(),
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
