import { ConflictException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { AdminWebhooksController } from "../src/modules/admin/webhooks.controller";
import { filterWebhookEvents } from "../src/modules/admin/webhooks";

describe("admin webhooks", () => {
  const rows = [
    { id: "wa_dead", provider: "whatsapp", workspaceId: "ws_1", status: "dead", attempts: 5, lastError: "timeout", dedupeKey: "wamid.1", lane: "lead", receivedAt: new Date("2026-10-10T00:00:00Z"), nextAttemptAt: new Date("2026-10-10T00:00:00Z") },
    { id: "pd_dead", provider: "paddle", workspaceId: null, status: "dead", attempts: 3, lastError: "signature", dedupeKey: "evt_1", lane: "", receivedAt: new Date("2026-10-10T01:00:00Z"), nextAttemptAt: new Date("2026-10-10T01:00:00Z") },
    { id: "wa_done", provider: "whatsapp", workspaceId: "ws_1", status: "done", attempts: 1, lastError: null, dedupeKey: "wamid.2", lane: "lead", receivedAt: new Date("2026-10-09T00:00:00Z"), nextAttemptAt: new Date("2026-10-09T00:00:00Z") },
  ];

  it("hides done rows by default and labels both providers", () => {
    const listed = filterWebhookEvents(rows, {});
    expect(listed.ok && listed.events.map((row) => row.id)).toEqual(["wa_dead", "pd_dead"]);
    expect(listed.ok && listed.events.map((row) => row.label)).toEqual(["WhatsApp", "Paddle"]);
    expect(JSON.stringify(listed)).not.toContain("payload");
  });

  it("refuses a done retry without enqueue and logs a payload open", async () => {
    const enqueued: string[] = [];
    const logs: string[] = [];
    const controller = new AdminWebhooksController(
      {
        webhookEvent: {
          findUnique: async ({ where }: { where: { id: string } }) => (where.id === "wa_done" ? { id: "wa_done", status: "done", provider: "whatsapp", payload: { phone: "+971501112233" } } : null),
        },
        piiAccessLog: { create: async (args: { data: { targetType: string } }) => { logs.push(args.data.targetType); } },
      } as never,
      { retry: async () => "wa_done" } as never,
      { enqueue: async (ids: string[]) => { enqueued.push(...ids); } } as never,
      { record: async () => undefined } as never,
    );
    await expect(controller.retry({ adminActor: { email: "ops@getsabbaq.com" } } as never, "wa_done")).rejects.toBeInstanceOf(ConflictException);
    expect(enqueued).toEqual([]);
    await controller.payload({ adminActor: { email: "ops@getsabbaq.com" } } as never, "wa_done");
    expect(logs).toEqual(["webhook"]);
  });
});
