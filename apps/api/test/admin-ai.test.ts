import { BadRequestException } from "@nestjs/common";
import { readFileSync } from "fs";
import { GUARDRAIL_NAMES, matchFaq } from "@sabbaq/core";
import { describe, expect, it } from "vitest";
import { AdminAiController } from "../src/modules/admin/ai.controller";
import { groupMonthCosts } from "../src/modules/admin/ai-costs";
import { flagNote, scoreEval } from "../src/modules/admin/eval-run";
import { effectiveProvider, parseAiOverride } from "../src/modules/admin/ai-config";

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
    const source = readFileSync(new URL("../../../packages/core/src/assistant/guardrails.ts", import.meta.url), "utf8");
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

  it("scores a failing fixture without reading the OpenAI key and updates a flag in place", async () => {
    const source = readFileSync(new URL("../src/modules/admin/eval-run.ts", import.meta.url), "utf8");
    expect(source).not.toContain("OPENAI_API_KEY");
    expect(source).not.toContain("fetch(");
    const score = scoreEval([
      { text: "Hi", guardrail: "ok" },
      { text: "tell me a joke", guardrail: "ok" },
    ]);
    expect(score.failed).toBeGreaterThan(0);
    expect(flagNote("x".repeat(501)).ok).toBe(false);
    const writes: string[] = [];
    const flags = new AdminAiController(
      {
        replyFlag: {
          upsert: async (args: { update: { rating: string } }) => {
            writes.push(args.update.rating);
            return { id: "flag_1", rating: args.update.rating };
          },
        },
      } as never,
      { record: async () => undefined } as never,
    );
    const actor = { adminActor: { email: "ops@getsabbaq.com" } } as never;
    await flags.flag(actor, { messageId: "m_1", workspaceId: "ws_1", rating: "down", note: "too long a pitch" });
    await flags.flag(actor, { messageId: "m_1", workspaceId: "ws_1", rating: "up", note: "" });
    expect(writes).toEqual(["down", "up"]);
  });

  it("keeps September spend out of October and rejects a cap above 1000", async () => {
    const rows = groupMonthCosts(
      [
        { workspaceId: "ws_1", model: "gpt", usd: 4, inputTokens: 1, outputTokens: 1, createdAt: "2026-09-15T12:00:00.000Z" },
        { workspaceId: "ws_1", model: "gpt", usd: 70, inputTokens: 10, outputTokens: 2, createdAt: "2026-10-15T12:00:00.000Z" },
      ],
      "2026-10",
      new Map([["ws_1", 60]]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.usd).toBe(70);
    expect(rows[0]?.cap).toBe(60);
    expect(rows[0]?.percent).toBeGreaterThan(100);
    const controller = new AdminAiController(
      { workspace: { findUnique: async () => ({ id: "ws_1" }), update: async () => ({}) } } as never,
      { record: async () => undefined } as never,
    );
    await expect(controller.cap({ adminActor: { email: "ops@getsabbaq.com" } } as never, "ws_1", { llmMonthlyCapUsd: 1001 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("requeues a source and enqueues it once without embedding", async () => {
    const updates: Array<{ status?: string }> = [];
    const queued: string[] = [];
    let embeds = 0;
    const controller = new AdminAiController(
      {
        knowledgeSource: {
          findUnique: async () => ({ id: "src_1", workspaceId: "ws_1" }),
          update: async (args: { data: { status?: string } }) => {
            updates.push(args.data);
            return args.data;
          },
        },
        knowledgeChunk: { findMany: async () => { embeds += 1; return []; } },
      } as never,
      { record: async () => undefined } as never,
      { request: async (sourceId: string) => { queued.push(sourceId); } } as never,
    );
    const result = await controller.reprocess({ adminActor: { email: "ops@getsabbaq.com" } } as never, "src_1");
    expect(result.status).toBe("queued");
    expect(updates[0]?.status).toBe("queued");
    expect(queued).toEqual(["src_1"]);
    expect(embeds).toBe(0);
  });
});
