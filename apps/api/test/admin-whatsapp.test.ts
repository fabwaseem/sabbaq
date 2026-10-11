import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { tokenHealth } from "@sabbaq/core";
import { AdminWhatsappController } from "../src/modules/admin/whatsapp-admin.controller";
import { presentNumber, refreshFromGraph } from "../src/modules/admin/whatsapp-admin";
import { isAdminKeyPath } from "../src/modules/desk/desk.guard";

describe("whatsapp inventory", () => {
  it("stores the Graph quality string and never returns the access token", async () => {
    const patch = refreshFromGraph({ quality_rating: "GREEN", messaging_limit_tier: "TIER_1K", account_mode: "LIVE" });
    expect(patch.qualityRating).toBe("GREEN");
    const shown = presentNumber({
      id: "wa_1",
      displayNumber: "+971501112233",
      tokenExpiresAt: new Date("2020-01-01T00:00:00Z"),
      tokenIsValid: true,
      tokenInvalid: false,
      tokenCheckedAt: new Date("2026-01-01T00:00:00Z"),
      qualityRating: "GREEN",
      accessTokenEnc: "v2:secret",
    }, true);
    expect(shown.tokenHealth).toBe(tokenHealth({ connected: true, expiresAt: new Date("2020-01-01T00:00:00Z"), isValid: true, checkedAt: new Date("2026-01-01T00:00:00Z") }));
    expect(shown.tokenHealth).toBe("expired");
    expect(JSON.stringify(shown)).not.toContain("accessTokenEnc");
    expect(JSON.stringify(shown)).not.toContain("v2:secret");
    const updates: unknown[] = [];
    const controller = new AdminWhatsappController({
      whatsAppConnection: {
        findUnique: async () => ({ id: "wa_1", wabaId: "waba", accessTokenEnc: "v2:secret" }),
        update: async (args: { data: unknown }) => { updates.push(args.data); },
      },
    } as never);
    controller.graph = async () => ({ quality_rating: "YELLOW", messaging_limit_tier: "TIER_250", account_mode: "LIVE" });
    const refreshed = await controller.refresh("wa_1");
    expect(refreshed.qualityRating).toBe("YELLOW");
    expect(JSON.stringify(updates)).not.toContain("v2:secret");
    expect(JSON.stringify(refreshed)).not.toContain("accessTokenEnc");
  });

  it("submits templates for one workspace and audits the returned count", async () => {
    const audits: Array<{ meta?: { count?: number } }> = [];
    const controller = new AdminWhatsappController(
      {} as never,
      { submitTemplates: async () => ({ templates: [{ name: "hello" }, { name: "viewing" }], failed: [{ name: "viewing", message: "rejected" }] }) } as never,
      { record: async (input: { meta?: { count?: number } }) => { audits.push(input); } } as never,
    );
    const result = await controller.submit({ adminActor: { email: "ops@getsabbaq.com" } } as never, "ws_1");
    expect(result.count).toBe(2);
    expect(result.failed).toHaveLength(1);
    expect(audits[0]?.meta?.count).toBe(2);
    await expect(controller.submit({ adminActor: { email: "ops@getsabbaq.com" } } as never, "ws_1,ws_2")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("connects a pasted token and audits the ids without the token", async () => {
    const secret = "EAAmanual-token-not-real-0001";
    const audits: Array<{ action: string; meta?: Record<string, string> }> = [];
    const controller = new AdminWhatsappController(
      {} as never,
      { connectManual: async () => ({ phoneNumberId: "pn-manual", wabaId: "waba-manual", connected: true }) } as never,
      { record: async (input: { action: string; meta?: Record<string, string> }) => { audits.push(input); } } as never,
    );
    const result = await controller.connect(
      { adminActor: { email: "ops@getsabbaq.com" } } as never,
      "ws_1",
      { wabaId: "waba-manual", phoneNumberId: "pn-manual", token: secret, label: "Main" },
    );
    expect(result).toEqual({ ok: true, phoneNumberId: "pn-manual", wabaId: "waba-manual" });
    expect(audits[0]).toMatchObject({ action: "whatsapp.manual_connect", meta: { wabaId: "waba-manual", phoneNumberId: "pn-manual" } });
    expect(JSON.stringify({ result, audits })).not.toContain(secret);
    expect(isAdminKeyPath("/v1/admin/whatsapp/workspaces/ws_1/connect")).toBe(true);
    expect(isAdminKeyPath("/v1/admin/whatsapp/workspaces/ws_1/templates/submit")).toBe(true);
    await expect(controller.connect({ adminActor: { email: "ops@getsabbaq.com" } } as never, "ws_1,ws_2", { token: secret })).rejects.toBeInstanceOf(BadRequestException);
  });
});
