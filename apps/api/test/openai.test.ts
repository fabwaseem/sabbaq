import { afterEach, describe, expect, it } from "vitest";
import { FSI, PDI } from "@sabbaq/core";
import { APIError, APIUserAbortError } from "openai";
import { EXTRACTION_SCHEMA } from "../src/modules/llm/llm-prompt";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import { activeProvider, LlmService } from "../src/modules/llm/llm";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import { OpenAIService } from "../src/modules/llm/openai";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

afterEach(() => {
  delete process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_REPLY_MODEL;
  delete process.env.OPENAI_EXTRACT_MODEL;
  delete process.env.OPENAI_TRANSCRIBE_MODEL;
  delete process.env.OPENAI_REPLY_TIMEOUT_MS;
  delete process.env.OPENAI_EXTRACT_TIMEOUT_MS;
  delete process.env.OPENAI_DAILY_TOKEN_CAP;
  delete process.env.LLM_PROVIDER;
  delete process.env.GEMINI_API_KEY;
});

function notesOf(service: OpenAIService): string[] {
  const notes: string[] = [];
  const log = (service as unknown as { log: { warn: (message: unknown) => void; log: (message: unknown) => void } }).log;
  log.warn = (message) => notes.push(`warn:${String(message)}`);
  log.log = (message) => notes.push(`log:${String(message)}`);
  return notes;
}

function service(): OpenAIService {
  process.env.OPENAI_API_KEY = "sk-test";
  return new OpenAIService();
}

function chat(create: (body: Record<string, unknown>) => Promise<unknown>) {
  return {
    chat: { completions: { create } },
    audio: { transcriptions: { create: async () => ({ text: "" }) } },
  };
}

describe("openai provider", () => {
  it("extracts with a strict json schema and a 160 token cap", async () => {
    const openai = service();
    let body: Record<string, unknown> = {};
    openai.setClient(
      chat(async (request) => {
        body = request;
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  intent: "buy",
                  budgetMinAed: 1_080_000,
                  budgetMaxAed: 1_320_000,
                  area: "JVC",
                  bedrooms: 1,
                  timeline: null,
                  financing: null,
                  purpose: null,
                }),
              },
            },
          ],
          usage: { prompt_tokens: 20, completion_tokens: 30 },
        };
      }),
    );
    const result = await openai.extract("about 1.2 million in JVC");
    const format = body.response_format as { json_schema: { name: string; strict: boolean } };
    expect(body.max_completion_tokens).toBe(160);
    const prompt = (body.messages as Array<{ content: string }>)[0].content;
    expect(prompt.length).toBeLessThan(500);
    const schemaChars = JSON.stringify(EXTRACTION_SCHEMA).length;
    console.log(`EXTRACT_PROMPT_CHARS ${prompt.length} SCHEMA_CHARS ${schemaChars}`);
    expect(body.model).toBe("gpt-4.1-mini");
    expect(format.json_schema.strict).toBe(true);
    expect(format.json_schema.name).toBe("qualification");
    expect(result.patch).toMatchObject({ intent: "buy", area: "JVC", budgetMaxAed: 1_320_000 });
    expect(result.usage?.outcome).toBe("openai_ok");
    expect(result.usage?.inputTokens).toBe(20);
    expect(result.usage?.outputTokens).toBe(30);
    expect(result.usage?.usd).toBeCloseTo((20 * 0.4 + 30 * 1.6) / 1_000_000);
  });

  it("caps reply tokens and tells the model the agent is female", async () => {
    const openai = service();
    let body: Record<string, unknown> = {};
    openai.setClient(
      chat(async (request) => {
        body = request;
        return {
          choices: [{ message: { content: "تبين تشتري ولا تستأجر؟" } }],
          usage: { prompt_tokens: 10, completion_tokens: 8 },
        };
      }),
    );
    const result = await openai.polish({ text: "Are you looking to buy or rent?" }, "ar", [], undefined, "female");
    const prompt = (body.messages as Array<{ content: string }>)[0].content;
    expect(body.max_completion_tokens).toBe(300);
    expect(body.response_format).toBeUndefined();
    expect(prompt).toContain("وكيلة مرخّصة");
    expect(prompt).toContain("Do not translate or transliterate names.");
    expect(result.text).toBe("تبين تشتري ولا تستأجر؟");
    expect(result.usage?.outcome).toBe("openai_ok");
  });

  it("isolates listing refs, prices, and phones in Arabic replies", async () => {
    const openai = service();
    openai.setClient(
      chat(async () => ({
        choices: [{ message: { content: "شوف MAR-S-1-06 بسعر AED 1,650,000 أو كلم +971501112233" } }],
        usage: { prompt_tokens: 10, completion_tokens: 8 },
      })),
    );
    const wrapped = await openai.polish({ text: "شوف MAR-S-1-06 بسعر AED 1,650,000" }, "ar", [1_650_000]);
    expect(wrapped.text).toContain(`${FSI}MAR-S-1-06`);
    expect(wrapped.text).toContain(`${FSI}AED 1,650,000`);
    expect(wrapped.text).toContain(`${FSI}+971501112233`);
  });

  it("sends a qualification question verbatim when the model would rewrite it", async () => {
    const openai = service();
    let calls = 0;
    openai.setClient(
      chat(async () => {
        calls += 1;
        return {
          choices: [{ message: { content: "هل السكن أو للاستثمار؟" } }],
          usage: { prompt_tokens: 8, completion_tokens: 8 },
        };
      }),
    );
    const question = "هل للسكن أم للاستثمار؟";
    const result = await openai.polish({ text: question, verbatim: true }, "ar", []);
    expect(calls).toBe(0);
    expect(result.text).toBe(question);
    expect(result.usage).toBeNull();
  });

  it("falls back to the template when the model transliterates a name", async () => {
    const openai = service();
    openai.setClient(
      chat(async () => ({
        choices: [{ message: { content: "حوّلتك إلى ليلى حسن." } }],
        usage: { prompt_tokens: 4, completion_tokens: 4 },
      })),
    );
    const template = "I've handed you to Layla Hassan.";
    const result = await openai.polish({ text: template }, "ar", [], undefined, null, ["Layla Hassan"]);
    expect(result.text).toBe(template);
  });

  it("attaches waw directly before the isolated agent name", async () => {
    const openai = service();
    openai.setClient(
      chat(async () => ({
        choices: [{ message: { content: "اختر وقتاً و Layla Hassan تؤكده." } }],
        usage: { prompt_tokens: 4, completion_tokens: 6 },
      })),
    );
    const result = await openai.polish(
      { text: "اختر وقتاً و Layla Hassan تؤكده." },
      "ar",
      [],
      undefined,
      "female",
      ["Layla Hassan"],
    );
    expect(result.text).toContain(`و${FSI}Layla Hassan${PDI}`);
    expect(result.text).not.toContain("و Layla");
    expect(result.text).not.toContain("ليلى");
  });

  it("corrects Arabic hamzas and drops the product name from a rewrite", async () => {
    const openai = service();
    let prompt = "";
    openai.setClient(
      chat(async (request) => {
        prompt = (request.messages as Array<{ content: string }>)[0].content;
        return {
          choices: [
            {
              message: {
                content: "Sabbaq أأكد الحجز للتاكيد انشاء الله اذا تبي MAR-S-1-06",
              },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 12 },
        };
      }),
    );
    const result = await openai.polish(
      { text: "تم تأكيد المعاينة غداً الساعة 10:00 صباحاً مع Layla." },
      "ar",
      [],
    );
    expect(prompt).toContain("Use correct Arabic orthography, including hamzas.");
    expect(prompt).toContain("Do not name any software product.");
    expect(result.text).not.toMatch(/Sabbaq|سبّاق/);
    expect(result.text).toContain("أؤكد");
    expect(result.text).toContain("للتأكيد");
    expect(result.text).toContain("إن شاء الله");
    expect(result.text).toContain("إذا تبي");
    expect(result.text).not.toContain("أأكد");
    expect(result.text).not.toContain("للتاكيد");
    expect(result.text).toContain(`${FSI}MAR-S-1-06`);
  });

  it("returns the canned reply on timeout without logging the error text", async () => {
    const openai = service();
    const notes = notesOf(openai);
    openai.setClient(
      chat(async () => {
        throw new APIUserAbortError({ message: "aborted sk-secret the lead said hello" });
      }),
    );
    const result = await openai.polish({ text: "Are you looking to buy or rent?" }, "en", []);
    expect(result.text).toBe("Are you looking to buy or rent?");
    expect(result.usage?.outcome).toBe("openai_timeout");
    expect(result.usage?.usd).toBe(0);
    expect(notes[0]).toMatch(/^warn:OpenAI gpt-4\.1-mini timeout \d+ms$/);
    expect(notes.join("\n")).not.toContain("sk-secret");
    expect(notes.join("\n")).not.toContain("hello");
  });

  it("logs 429 without the response body", async () => {
    const openai = service();
    const notes = notesOf(openai);
    openai.setClient(
      chat(async () => {
        throw APIError.generate(429, { message: "rate limit sk-secret" }, "rate limit sk-secret", new Headers());
      }),
    );
    const result = await openai.polish({ text: "Are you looking to buy or rent?" }, "en", []);
    expect(result.text).toBe("Are you looking to buy or rent?");
    expect(result.usage?.outcome).toBe("openai_http_error");
    expect(notes[0]).toMatch(/^warn:OpenAI gpt-4\.1-mini 429 \d+ms$/);
    expect(notes.join("\n")).not.toContain("sk-secret");
    expect(notes.join("\n")).not.toContain("rate limit");
  });

  it("rejects an unsafe reply and keeps the token cost", async () => {
    const openai = service();
    const notes = notesOf(openai);
    openai.setClient(
      chat(async () => ({
        choices: [{ message: { content: "I've confirmed the viewing for the secret lead" } }],
        usage: { prompt_tokens: 4, completion_tokens: 6 },
      })),
    );
    const result = await openai.polish({ text: "Are you looking to buy or rent?" }, "en", []);
    expect(result.text).toBe("Are you looking to buy or rent?");
    expect(result.usage?.outcome).toBe("openai_rejected");
    expect(result.usage?.inputTokens).toBe(4);
    expect(result.usage?.usd).toBeGreaterThan(0);
    expect(notes).toEqual([expect.stringMatching(/^warn:OpenAI gpt-4\.1-mini safety-rejected \d+ms$/)]);
    expect(notes.join("\n")).not.toContain("secret");
  });

  it("uses the canned reply once the daily token cap is reached", async () => {
    process.env.OPENAI_DAILY_TOKEN_CAP = "10";
    const openai = service();
    const notes = notesOf(openai);
    let calls = 0;
    openai.setClient(
      chat(async () => {
        calls += 1;
        return {
          choices: [{ message: { content: "Are you looking to buy or rent?" } }],
          usage: { prompt_tokens: 8, completion_tokens: 8 },
        };
      }),
    );
    const first = await openai.polish({ text: "Are you looking to buy or rent?" }, "en", []);
    const second = await openai.polish({ text: "Are you looking to buy or rent?" }, "en", []);
    expect(first.usage?.outcome).toBe("openai_ok");
    expect(second.text).toBe("Are you looking to buy or rent?");
    expect(second.usage).toBeNull();
    expect(calls).toBe(1);
    expect(notes).toContain("warn:OpenAI daily token cap reached; canned fallback");
    expect(notes.join("\n")).not.toContain("circuit open");
  });

  it("transcribes with the configured model and records token usage", async () => {
    process.env.OPENAI_TRANSCRIBE_MODEL = "gpt-4o-mini-transcribe";
    const openai = service();
    let model = "";
    openai.setClient({
      chat: { completions: { create: async () => ({ choices: [] }) } },
      audio: {
        transcriptions: {
          create: async (body: { model: string }) => {
            model = body.model;
            return { text: "I want a two bedroom", usage: { type: "tokens", input_tokens: 12, output_tokens: 5 } };
          },
        },
      },
    });
    const heard = await openai.transcribe(Buffer.from("abc"), "audio/ogg");
    expect(model).toBe("gpt-4o-mini-transcribe");
    expect(heard.text).toBe("I want a two bedroom");
    expect(heard.usage?.outcome).toBe("openai_ok");
    expect(heard.usage?.inputTokens).toBe(12);
    expect(heard.usage?.outputTokens).toBe(5);
  });
});

describe("provider selection", () => {
  it("defaults to openai when that key is set, otherwise gemini", () => {
    expect(activeProvider({ OPENAI_API_KEY: "sk", GEMINI_API_KEY: "g" })).toBe("openai");
    expect(activeProvider({ GEMINI_API_KEY: "g" })).toBe("gemini");
    expect(activeProvider({})).toBe("off");
    expect(activeProvider({ LLM_PROVIDER: "gemini", OPENAI_API_KEY: "sk", GEMINI_API_KEY: "g" })).toBe("gemini");
    expect(activeProvider({ LLM_PROVIDER: "openai", GEMINI_API_KEY: "g" })).toBe("gemini");
    expect(activeProvider({ LLM_PROVIDER: "gemini", OPENAI_API_KEY: "sk" })).toBe("openai");
  });

  it("reports llm on health and keeps gemini for the gemini provider only", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    delete process.env.GEMINI_API_KEY;
    delete process.env.LLM_PROVIDER;
    const openaiDesk = new DeskService(
      {} as PrismaService,
      {} as WhatsAppService,
      new LlmService(new GeminiService(), new OpenAIService()),
      { context: async () => null } as unknown as OnboardingService,
    );
    const openaiHealth = await openaiDesk.health();
    expect(openaiHealth.llm).toBe("openai");
    expect(openaiHealth.gemini).toBe(false);

    delete process.env.OPENAI_API_KEY;
    process.env.GEMINI_API_KEY = "test-key";
    process.env.LLM_PROVIDER = "gemini";
    const geminiDesk = new DeskService(
      {} as PrismaService,
      {} as WhatsAppService,
      new LlmService(new GeminiService(), new OpenAIService()),
      { context: async () => null } as unknown as OnboardingService,
    );
    const geminiHealth = await geminiDesk.health();
    expect(geminiHealth.llm).toBe("gemini");
    expect(geminiHealth.gemini).toBe(true);
  });
});
