import { BadRequestException } from "@nestjs/common";
import { readFileSync } from "fs";
import { GUARDRAIL_NAMES, matchFaq } from "@sabbaq/core";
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

  it("restores a prompt as a new row and keeps the body out of the audit", async () => {
    const source = readFileSync(new URL("../../../packages/core/src/guardrails.ts", import.meta.url), "utf8");
    const returned = [...source.matchAll(/return "([a-z_]+)"/g)].map((match) => match[1]);
    for (const name of returned) expect(GUARDRAIL_NAMES).toContain(name);
    const created: Array<{ body: string }> = [];
    const audits: unknown[] = [];
    const prompts = new AdminAiController(
      {
        promptVersion: {
          findUnique: async () => ({ id: "old", workspaceId: "ws_1", kind: "persona", body: "warm tone yesterday" }),
          create: async (args: { data: { body: string } }) => {
            created.push(args.data);
            return { id: "new" };
          },
        },
      } as never,
      { record: async (input: unknown) => { audits.push(input); } } as never,
    );
    const restored = await prompts.savePrompt({ adminActor: { email: "ops@getsabbaq.com" } } as never, { restoreId: "old" });
    expect(restored.restored).toBe(true);
    expect(created).toHaveLength(1);
    expect(created[0]?.body).toBe("warm tone yesterday");
    expect(JSON.stringify(audits)).not.toContain("warm tone");
  });
});
