import { BadRequestException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const previousMode = process.env.PRODUCT_MODE;
const START = new Date("2026-10-08T06:00:00Z");

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

describe("desk agent reply report", () => {
  it("reads this workspace only and keeps a portal email out of the WhatsApp filter", async () => {
    process.env.PRODUCT_MODE = "1";
    let where: { workspaceId?: string } | undefined;
    const rows = [
      conversation({ id: "wa", source: null, assignedAgent: { id: "a1", name: "Layla" }, assignedAgentId: "a1" }),
      conversation({
        id: "bayut",
        source: "bayut",
        sourceReceivedAt: START,
        assignedAgent: { id: "a2", name: "Omar" },
        assignedAgentId: "a2",
      }),
      conversation({ id: "other", workspaceId: "ws-2", assignedAgent: null, assignedAgentId: null }),
    ];
    const desk = new DeskService(
      {
        workspace: { findUnique: async () => workspaceRow() },
        conversation: {
          findMany: async (args: { where?: { workspaceId?: string } }) => {
            where = args.where;
            return rows.filter((row) => !args.where?.workspaceId || row.workspaceId === args.where.workspaceId);
          },
        },
      } as unknown as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      {} as OnboardingService,
    );
    const report = await desk.agentReplyReport("ws-1", { source: "whatsapp" });
    expect(where).toEqual({ workspaceId: "ws-1" });
    expect(report.agents.map((row) => row.agentName)).toEqual(["Layla"]);
    expect(report.totals.leads).toBe(1);
    expect(report.note).toContain("Sabbaq's own figures");
    await expect(desk.agentReplyReport("ws-1", { source: "sms" })).rejects.toBeInstanceOf(BadRequestException);
  });
});

function workspaceRow() {
  return {
    id: "ws-1",
    slug: "palm",
    name: "Palm",
    brandName: "Palm",
    languages: ["en", "ar"],
    timezone: "Asia/Dubai",
    businessHours: {},
    slotRules: {},
    slaMinutes: 15,
    shadowMode: false,
    managerName: "Ada",
    managerPhone: "+971500000000",
    rrCursor: 0,
    areas: [],
    fixedDemoSlots: false,
    simulatorEnabled: false,
    webhookOverride: false,
  };
}

function conversation(patch: Record<string, unknown>) {
  return {
    id: "c1",
    workspaceId: "ws-1",
    status: "new",
    channel: "whatsapp",
    createdAt: START,
    firstInboundAt: START,
    firstReplyAt: new Date(START.getTime() + 3 * 60 * 1000),
    handedOffAt: null,
    agentAckAt: null,
    slaAlertedAt: null,
    state: {},
    isTest: false,
    systemThread: false,
    assignedAgentId: null,
    assignedAgent: null,
    source: null,
    sourceReceivedAt: null,
    ...patch,
  };
}
