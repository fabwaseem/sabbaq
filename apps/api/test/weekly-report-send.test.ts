import { afterEach, describe, expect, it } from "vitest";
import { WEEKLY_REPORT_ACTOR } from "@sabbaq/core";
import { DeskService } from "../src/desk.service";
import { GeminiService } from "../src/gemini";
import type { OnboardingService } from "../src/onboarding";
import type { PrismaService } from "../src/prisma.service";
import type { WhatsAppService } from "../src/whatsapp";

const previousMode = process.env.PRODUCT_MODE;
const monday = new Date("2026-10-12T05:00:00.000Z");

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

describe("automatic weekly report", () => {
  it("sends once per workspace-week in product mode and skips a workspace with no recipient", async () => {
    process.env.PRODUCT_MODE = "1";
    delete process.env.RESEND_API_KEY;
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
  });
});
