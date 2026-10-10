import { ConflictException } from "@nestjs/common";
import { adminCan } from "@sabbaq/core";
import { describe, expect, it } from "vitest";
import { AdminReportsController } from "../src/admin/reports-admin.controller";
import { leakTable } from "../src/admin/reports";

describe("admin reports", () => {
  it("sends once inside an hour and hides workspaces under five leads", async () => {
    expect(leakTable([
      { workspaceId: "a", name: "Small", leads: 4, leaked: 2 },
      { workspaceId: "b", name: "Large", leads: 5, leaked: 1 },
    ]).map((row) => row.name)).toEqual(["Large"]);
    expect(adminCan("finance", "billing.read")).toBe(true);
    expect(adminCan("finance", "support.read")).toBe(false);
    let mails = 0;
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
          findUnique: async () => ({ reportRecipients: [{ name: "Ada", contact: "ada@getsabbaq.com", weekday: 1, time: "09:00" }] }),
        },
      } as never,
      { weeklyReport: async () => ({ week: "2026-W41" }) } as never,
      { record: async () => undefined } as never,
      async () => {
        mails += 1;
      },
    );
    const actor = { adminActor: { email: "ops@getsabbaq.com", role: "ops" } } as never;
    await controller.send(actor, { workspaceId: "ws-1", week: "2026-W41" });
    await expect(controller.send(actor, { workspaceId: "ws-1", week: "2026-W41" })).rejects.toBeInstanceOf(ConflictException);
    expect(mails).toBe(1);
  });
});
