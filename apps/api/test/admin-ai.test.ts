import { BadRequestException } from "@nestjs/common";
import { matchFaq } from "@sabbaq/core";
import { describe, expect, it } from "vitest";
import { AdminAiController } from "../src/admin/ai.controller";
import { effectiveProvider, parseAiOverride } from "../src/admin/ai-config";

describe("admin ai config", () => {
  it("rejects undisclosed Gemini and an unknown model, and kill forces off", async () => {
    expect(parseAiOverride({ provider: "gemini", model: "default" }, false).error).toBe("gemini_not_disclosed");
    expect(parseAiOverride({ provider: "openai", model: "not-a-model" }, true).error).toBe("model");
    expect(effectiveProvider({ envProvider: "openai", workspaceProvider: "gemini", killed: true })).toBe("off");
    expect(effectiveProvider({ envProvider: "openai", workspaceProvider: "off", killed: false })).toBe("off");
    expect(matchFaq("where is the office", [{ label: "office", answerEn: "Marina", answerAr: "مارينا", keywords: ["office"] }])?.answerEn).toBe("Marina");
    const controller = new AdminAiController(
      { workspace: { findUnique: async () => ({ id: "ws_1" }) } } as never,
      { record: async () => undefined } as never,
    );
    await expect(controller.workspace({ adminActor: { email: "ops@getsabbaq.com" } } as never, "ws_1", { provider: "openai", model: "mystery" })).rejects.toBeInstanceOf(BadRequestException);
  });
});
