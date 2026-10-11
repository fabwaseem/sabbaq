import { BadRequestException, ConflictException } from "@nestjs/common";
import { adminCan } from "@sabbaq/core";
import { afterEach, describe, expect, it } from "vitest";
import { AdminReportsController } from "../src/modules/admin/reports-admin.controller";
import { leakTable } from "../src/modules/admin/reports";

const previousKey = process.env.RESEND_API_KEY;
const previousFrom = process.env.EMAIL_FROM;

afterEach(() => {
  restore("RESEND_API_KEY", previousKey);
  restore("EMAIL_FROM", previousFrom);
});

function restore(name: "RESEND_API_KEY" | "EMAIL_FROM", value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe("admin reports", () => {
  it("sends once inside an hour and hides workspaces under five leads", async () => {
    expect(leakTable([
      { workspaceId: "a", name: "Small", leads: 4, leaked: 2 },
      { workspaceId: "b", name: "Large", leads: 5, leaked: 1 },
    ]).map((row) => row.name)).toEqual(["Large"]);
    expect(adminCan("finance", "billing.read")).toBe(true);
    expect(adminCan("finance", "support.read")).toBe(false);
    let mails = 0;
    const sent: Array<{ subject: string; text: string }> = [];
    let last: { createdAt: Date } | null = null;
    const controller = new AdminReportsController(
      {
        reportSend: {
          findFirst: async () => last,
          create: async () => {
            last = { createdAt: new Date() };
            return { id: "send-1" };
          },
        },
        workspace: {
          findUnique: async () => ({
            mailLocale: "en",
            reportRecipients: [{ name: "Ada", contact: "ada@getsabbaq.com", weekday: 1, time: "09:00" }],
          }),
        },
      } as never,
      {
        weeklyReport: async () => ({
          week: "2026-W41",
          leads: { numerator: 4, denominator: 4 },
          medianFirstReply: { numerator: 120_000, denominator: 4, unanswered: false },
          underFiveMinPct: 25,
          handoffs: { numerator: 1, denominator: 4 },
          viewingsRequested: { numerator: 2, denominator: 4 },
          viewingsConfirmed: { numerator: 1, denominator: 4 },
          recovered: { numerator: 3, denominator: 4 },
        }),
      } as never,
      { record: async () => undefined } as never,
      async (message: { subject: string; text: string }) => {
        mails += 1;
        sent.push(message);
      },
    );
    const actor = { adminActor: { email: "ops@getsabbaq.com", role: "ops" } } as never;
    await controller.send(actor, { workspaceId: "ws-1", week: "2026-W41" });
    await expect(controller.send(actor, { workspaceId: "ws-1", week: "2026-W41" })).rejects.toBeInstanceOf(ConflictException);
    expect(mails).toBe(1);
    expect(sent[0]?.subject).toBe("Weekly report 2026-W41");
    expect(sent[0]?.text).toContain("Leads: 4");
    expect(sent[0]?.text).toContain("Median first reply: 2 min");
    expect(sent[0]?.text).toContain("Under 5 minutes: 25%");
    expect(sent[0]?.text).toContain("Handoffs: 1");
    expect(sent[0]?.text).toContain("Viewings: 2 requested, 1 confirmed");
    expect(sent[0]?.text).toContain("Recovered leads: 3");
    expect(sent[0]?.text).not.toBe(sent[0]?.subject);
  });

  it("does not throw or record a send when Resend is unset", async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    let created = 0;
    const original = globalThis.fetch;
    let called = 0;
    globalThis.fetch = (async () => {
      called += 1;
      throw new Error("Resend was called");
    }) as typeof fetch;
    try {
      const controller = new AdminReportsController(
        {
          reportSend: {
            findFirst: async () => null,
            create: async () => {
              created += 1;
              return { id: "send-1" };
            },
          },
          workspace: {
            findUnique: async () => ({
              mailLocale: "en",
              reportRecipients: [{ name: "Ada", contact: "ada@getsabbaq.com", weekday: 1, time: "09:00" }],
            }),
          },
        } as never,
        { weeklyReport: async () => ({ week: "2026-W41", leads: { numerator: 1, denominator: 1 } }) } as never,
        { record: async () => undefined } as never,
      );
      const actor = { adminActor: { email: "ops@getsabbaq.com", role: "ops" } } as never;
      await expect(controller.send(actor, { workspaceId: "ws-1", week: "2026-W41" })).resolves.toEqual({
        ok: true,
        sent: 0,
        report: { week: "2026-W41", leads: { numerator: 1, denominator: 1 } },
      });
      expect(created).toBe(0);
      expect(called).toBe(0);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("loads one workspace for the agent reply report and refuses a missing id", async () => {
    let query: { from?: string; to?: string; source?: string } | undefined;
    const controller = new AdminReportsController(
      {} as never,
      {
        agentReplyReport: async (_workspaceId: string, input: { from?: string; to?: string; source?: string }) => {
          query = input;
          return { agents: [], totals: { agentName: "Total" }, note: "Sabbaq's own figures" };
        },
      } as never,
    );
    await expect(controller.agents()).rejects.toBeInstanceOf(BadRequestException);
    const body = await controller.agents("ws-1", "2026-10-01", "2026-10-10", "bayut");
    expect(body?.report?.note).toContain("Sabbaq");
    expect(query).toEqual({ from: "2026-10-01", to: "2026-10-10", source: "bayut" });
  });
});
