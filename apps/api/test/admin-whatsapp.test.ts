import { describe, expect, it } from "vitest";
import { tokenHealth } from "@sabbaq/core";
import { AdminWhatsappController } from "../src/admin/whatsapp-admin.controller";
import { presentNumber, refreshFromGraph } from "../src/admin/whatsapp-admin";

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
});
