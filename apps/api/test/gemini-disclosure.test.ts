import { afterEach, describe, expect, it } from "vitest";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import { GEMINI_BLOCKED_WARNING, GEMINI_ONLY_LLM_FAULT, geminiUsable, llmStartupFault } from "../src/modules/llm/llm-gate";
import { activeProvider, LlmService } from "../src/modules/llm/llm";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import { OpenAIService } from "../src/modules/llm/openai";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const names = ["PRODUCT_MODE", "GEMINI_API_KEY", "OPENAI_API_KEY", "LLM_PROVIDER", "LLM_GEMINI_DISCLOSED"] as const;
const previous = new Map<string, string | undefined>(names.map((name) => [name, process.env[name]]));

afterEach(() => {
  for (const name of names) {
    const value = previous.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("Gemini disclosure", () => {
  it("keeps Gemini available in demo mode without the disclosure flag", () => {
    delete process.env.PRODUCT_MODE;
    delete process.env.LLM_GEMINI_DISCLOSED;
    delete process.env.OPENAI_API_KEY;
    process.env.GEMINI_API_KEY = "gemini-test-key";
    expect(geminiUsable()).toBe(true);
    expect(llmStartupFault()).toBeNull();
    expect(activeProvider()).toBe("gemini");
    expect(new GeminiService().configured).toBe(true);
    const llm = new LlmService(new GeminiService(), new OpenAIService());
    expect(() => llm.onModuleInit()).not.toThrow();
  });

  it("refuses Gemini in product mode unless LLM_GEMINI_DISCLOSED is set", async () => {
    process.env.PRODUCT_MODE = "1";
    delete process.env.LLM_GEMINI_DISCLOSED;
    process.env.GEMINI_API_KEY = "gemini-test-key";
    process.env.OPENAI_API_KEY = "sk-test";
    delete process.env.LLM_PROVIDER;
    expect(geminiUsable()).toBe(false);
    expect(activeProvider()).toBe("openai");
    expect(llmStartupFault()).toBeNull();
    expect(new GeminiService().configured).toBe(false);

    process.env.LLM_PROVIDER = "gemini";
    expect(activeProvider()).toBe("openai");
    const llm = new LlmService(new GeminiService(), new OpenAIService());
    const notes = notesOf(llm);
    llm.onModuleInit();
    expect(notes).toContain(`warn:${GEMINI_BLOCKED_WARNING}`);
    expect(notes.join("\n")).not.toContain("gemini-test-key");

    const desk = new DeskService(
      {} as PrismaService,
      {} as WhatsAppService,
      llm,
      { context: async () => null } as unknown as OnboardingService,
    );
    const health = await desk.health();
    expect(health.llm).toBe("openai");
    expect(health.gemini).toBe(false);
  });

  it("fails startup when Gemini is the only LLM in product mode and is not disclosed", () => {
    process.env.PRODUCT_MODE = "1";
    delete process.env.LLM_GEMINI_DISCLOSED;
    delete process.env.OPENAI_API_KEY;
    process.env.GEMINI_API_KEY = "gemini-test-key";
    expect(activeProvider()).toBe("off");
    expect(llmStartupFault()).toBe(GEMINI_ONLY_LLM_FAULT);
    expect(GEMINI_ONLY_LLM_FAULT).not.toContain("gemini-test-key");
    const llm = new LlmService(new GeminiService(), new OpenAIService());
    const notes = notesOf(llm);
    expect(() => llm.onModuleInit()).toThrow(GEMINI_ONLY_LLM_FAULT);
    expect(notes).toContain(`warn:${GEMINI_BLOCKED_WARNING}`);
    expect(new GeminiService().configured).toBe(false);
  });

  it("uses Gemini in product mode when the disclosure flag is set", () => {
    process.env.PRODUCT_MODE = "1";
    process.env.LLM_GEMINI_DISCLOSED = "true";
    delete process.env.OPENAI_API_KEY;
    process.env.GEMINI_API_KEY = "gemini-test-key";
    process.env.LLM_PROVIDER = "gemini";
    expect(geminiUsable()).toBe(true);
    expect(llmStartupFault()).toBeNull();
    expect(activeProvider()).toBe("gemini");
    expect(new GeminiService().configured).toBe(true);
    const llm = new LlmService(new GeminiService(), new OpenAIService());
    expect(() => llm.onModuleInit()).not.toThrow();
  });
});

function notesOf(service: LlmService): string[] {
  const notes: string[] = [];
  const log = (service as unknown as { log: { warn: (message: unknown) => void } }).log;
  log.warn = (message) => notes.push(`warn:${String(message)}`);
  return notes;
}
