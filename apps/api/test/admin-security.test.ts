import { readFileSync } from "fs";
import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { AdminSecurityController } from "../src/modules/admin/security.controller";

describe("admin security", () => {
  it("anonymises an old conversation and leaves consent and audit rows alone", async () => {
    const source = readFileSync(new URL("../src/modules/admin/security.controller.ts", import.meta.url), "utf8");
    expect(source).not.toContain("consentEvent.delete");
    expect(source).not.toContain("auditEvent.delete");
    const updated: string[] = [];
    const cutoff = new Date();
    cutoff.setUTCMonth(cutoff.getUTCMonth() - 24);
    const recent = new Date();
    const old = new Date("2020-01-01T00:00:00.000Z");
    const rows = [
      { id: "old", workspaceId: "ws", lastInboundAt: old },
      { id: "new", workspaceId: "ws", lastInboundAt: recent },
    ];
    let consent = 2;
    let audits = 3;
    const controller = new AdminSecurityController(
      {
        platformSetting: { findUnique: async () => null },
        dataRequest: { findMany: async () => [], create: async () => ({ id: "req-1" }) },
        retentionRun: { create: async () => ({ id: "run-1" }), update: async () => ({}) },
        conversation: {
          findMany: async (args: { where: { lastInboundAt: { lt: Date } } }) => rows.filter((row) => row.lastInboundAt < args.where.lastInboundAt.lt),
          update: async (args: { where: { id: string } }) => {
            updated.push(args.where.id);
            return {};
          },
        },
        consentEvent: { delete: async () => { consent -= 1; } },
        auditEvent: { delete: async () => { audits -= 1; } },
        workspace: { update: async () => { throw new Error("deleted"); } },
      } as never,
      { record: async () => undefined } as never,
    );
    const result = await controller.retain({ adminActor: { email: "owner@getsabbaq.com", role: "owner", sid: "sid" } } as never);
    expect(result.count).toBe(1);
    expect(updated).toEqual(["old"]);
    expect(consent).toBe(2);
    expect(audits).toBe(3);
    await controller.openRequest({ adminActor: { email: "owner@getsabbaq.com", sid: "sid" } } as never, { workspaceId: "ws", kind: "delete" });
    await expect(controller.revoke({ adminActor: { sid: "mine", email: "owner@getsabbaq.com" } } as never, "mine")).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.allowlist({ adminActor: { email: "owner@getsabbaq.com" }, header: () => "" } as never, { list: "203.0.113.8" }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
