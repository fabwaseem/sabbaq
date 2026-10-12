import { afterEach, describe, expect, it } from "vitest";
import { SEED_AGENTS, SEED_LISTINGS } from "@sabbaq/core";
import { DeskService, isMissingRow } from "../src/modules/desk/desk.service";
import { GeminiService, GEMINI_CIRCUIT_OPEN_MS } from "../src/modules/llm/gemini";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_REPLY_MODEL;
  delete process.env.GEMINI_REPLY_FALLBACK_MODEL;
  delete process.env.GEMINI_REPLY_TIMEOUT_MS;
  delete process.env.GEMINI_EXTRACT_TIMEOUT_MS;
});

function hang(_input: unknown, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init?.signal;
    const abort = () => {
      const error = new Error("The operation was aborted");
      error.name = "AbortError";
      reject(error);
    };
    if (!signal) return;
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function geminiText(text: string): Response {
  return json(200, {
    candidates: [{ content: { parts: [{ text }] } }],
    usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 6 },
  });
}

function notesOf(gemini: GeminiService): string[] {
  const notes: string[] = [];
  const log = (gemini as unknown as { log: { warn: (message: unknown) => void; log: (message: unknown) => void } }).log;
  log.warn = (message) => notes.push(`warn:${String(message)}`);
  log.log = (message) => notes.push(`log:${String(message)}`);
  return notes;
}

function service(): GeminiService {
  process.env.GEMINI_API_KEY = "test-key";
  return new GeminiService();
}

describe("gemini timeouts and fallback", () => {
  it("returns the deterministic reply when fetch hangs, inside the reply deadline", async () => {
    process.env.GEMINI_REPLY_TIMEOUT_MS = "400";
    process.env.GEMINI_REPLY_FALLBACK_MODEL = "gemini-3.5-flash-lite";
    process.env.GEMINI_REPLY_MODEL = "gemini-3.7-flash";
    const gemini = service();
    let calls = 0;
    globalThis.fetch = (input, init) => {
      calls += 1;
      return hang(input, init);
    };
    const notes = notesOf(gemini);
    const started = Date.now();
    const result = await gemini.polish({ text: "Are you looking to buy or rent?" }, "en", []);
    const elapsed = Date.now() - started;
    expect(result.text).toBe("Are you looking to buy or rent?");
    expect(result.usage?.outcome).toBe("gemini_timeout");
    expect(result.usage?.usd).toBe(0);
    expect(notes[0]).toMatch(/^warn:Gemini gemini-3\.7-flash timeout \d+ms$/);
    expect(notes.join("\n")).not.toContain("test-key");
    expect(calls).toBe(1);
    expect(elapsed).toBeLessThan(1_000);
  });

  it("falls back to the deterministic reply on 429 and 503 without retrying the same model", async () => {
    const gemini = service();
    const notes = notesOf(gemini);
    for (const status of [429, 503]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        return json(status, { error: { message: status === 503 ? "high demand" : "rate limit" } });
      };
      const started = Date.now();
      const result = await gemini.polish({ text: "Are you looking to buy or rent?" }, "en", []);
      expect(result.text, String(status)).toBe("Are you looking to buy or rent?");
      expect(calls, String(status)).toBe(1);
      expect(Date.now() - started, String(status)).toBeLessThan(1_000);
    }
    expect(notes.some((line) => /Gemini gemini-3\.5-flash-lite 429 \d+ms/.test(line))).toBe(true);
    expect(notes.some((line) => /Gemini gemini-3\.5-flash-lite 5xx \d+ms/.test(line))).toBe(true);
    expect(notes.join("\n")).not.toContain("rate limit");
    expect(notes.join("\n")).not.toContain("high demand");
    expect(notes.join("\n")).not.toContain("test-key");
  });

  it("tries the fallback model once when the primary returns 503 with time left", async () => {
    process.env.GEMINI_REPLY_MODEL = "gemini-3.7-flash";
    process.env.GEMINI_REPLY_FALLBACK_MODEL = "gemini-3.5-flash-lite";
    const gemini = service();
    const models: string[] = [];
    globalThis.fetch = async (input) => {
      const url = String(input);
      models.push(url);
      if (url.includes("gemini-3.7-flash")) return json(503, { error: { message: "high demand" } });
      return geminiText("Are you looking to buy or rent?");
    };
    const result = await gemini.polish({ text: "Are you looking to buy or rent?" }, "en", [1_150_000]);
    expect(models).toHaveLength(2);
    expect(models[0]).toContain("gemini-3.7-flash");
    expect(models[1]).toContain("gemini-3.5-flash-lite");
    expect(result.text).toBe("Are you looking to buy or rent?");
    expect(result.usage?.model).toBe("gemini-3.5-flash-lite");
  });

  it("does not call the fallback model when fallback is off", async () => {
    process.env.GEMINI_REPLY_MODEL = "gemini-3.7-flash";
    process.env.GEMINI_REPLY_FALLBACK_MODEL = "gemini-3.5-flash-lite";
    const gemini = service();
    gemini.allowFallback(false);
    const models: string[] = [];
    globalThis.fetch = async (input) => {
      models.push(String(input));
      return json(503, { error: { message: "high demand" } });
    };
    const result = await gemini.polish({ text: "Are you looking to buy or rent?" }, "en", []);
    expect(models).toHaveLength(1);
    expect(models[0]).toContain("gemini-3.7-flash");
    expect(result.text).toBe("Are you looking to buy or rent?");
  });

  it("logs a safety rejection without the model text", async () => {
    const gemini = service();
    const notes = notesOf(gemini);
    globalThis.fetch = async () => geminiText("I've confirmed the viewing for the secret lead");
    const result = await gemini.polish({ text: "Are you looking to buy or rent?" }, "en", []);
    expect(result.text).toBe("Are you looking to buy or rent?");
    expect(result.usage?.outcome).toBe("gemini_rejected");
    expect(notes).toEqual([expect.stringMatching(/^warn:Gemini gemini-3\.5-flash-lite safety-rejected \d+ms$/)]);
    expect(notes.join("\n")).not.toContain("secret");
  });

  it("opens the circuit after three failures, skips Gemini, then tries again", async () => {
    const gemini = service();
    let now = 1_000_000;
    gemini.setClock(() => now);
    const notes = notesOf(gemini);
    let calls = 0;
    let succeed = false;
    globalThis.fetch = async () => {
      calls += 1;
      if (!succeed) return json(503, { error: { message: "high demand" } });
      return geminiText('{"intent":"buy"}');
    };

    for (let i = 0; i < 3; i += 1) {
      await gemini.extract("budget about 1.2 million");
    }
    expect(notes.filter((line) => line.includes("circuit open"))).toEqual([
      `warn:Gemini circuit open for ${GEMINI_CIRCUIT_OPEN_MS / 1000}s`,
    ]);
    expect(notes.filter((line) => line.startsWith("warn:")).length).toBe(4);
    expect(notes.join("\n")).not.toContain("high demand");

    const blocked = calls;
    await gemini.extract("budget about 1.2 million");
    await gemini.polish({ text: "Are you looking to buy or rent?" }, "en", []);
    expect(calls).toBe(blocked);

    now += GEMINI_CIRCUIT_OPEN_MS;
    succeed = true;
    const again = await gemini.extract("budget about 1.2 million");
    expect(calls).toBe(blocked + 1);
    expect(again.patch.intent).toBe("buy");
    expect(notes.some((line) => line.includes("Gemini circuit closed"))).toBe(true);
  });
});

describe("seed building names", () => {
  it("renames leftover Demo buildings and leaves a customised name and the price", async () => {
    const db = memoryDb();
    db.setBuilding("MAR-S-2-05", "Marina Gate Demo");
    db.setBuilding("JVC-S-2-01", "Custom Tower");
    const price = db.price("MAR-S-2-05");
    const desk = new DeskService(
      db as unknown as PrismaService,
      {} as WhatsAppService,
      service() as never,
      {} as OnboardingService,
    );
    await desk.ensureSeed();
    expect(db.building("MAR-S-2-05")).toBe("Marina Crest Residences");
    expect(db.description("MAR-S-2-05")).toContain("Marina Crest Residences");
    expect(db.price("MAR-S-2-05")).toBe(price);
    expect(db.building("JVC-S-2-01")).toBe("Custom Tower");
    await desk.ensureSeed();
    expect(db.building("MAR-S-2-05")).toBe("Marina Crest Residences");
    expect(db.price("MAR-S-2-05")).toBe(price);
  });
});

describe("missing conversation rows", () => {
  it("recognises prisma missing-row errors", () => {
    expect(isMissingRow({ code: "P2025" })).toBe(true);
    expect(isMissingRow({ code: "P2003" })).toBe(true);
    expect(isMissingRow({ code: "P2002" })).toBe(false);
    expect(isMissingRow(new Error("nope"))).toBe(false);
  });
});

describe("webhook reply budget", () => {
  it("sends the deterministic reply within 6s when Gemini hangs, and skips a reset conversation", async () => {
    process.env.GEMINI_REPLY_TIMEOUT_MS = "4000";
    process.env.GEMINI_EXTRACT_TIMEOUT_MS = "3000";
    process.env.GEMINI_REPLY_FALLBACK_MODEL = "";
    const gemini = service();
    const db = memoryDb();
    globalThis.fetch = (input, init) => hang(input, init);
    const desk = new DeskService(
      db as unknown as PrismaService,
      {} as WhatsAppService,
      gemini,
      {} as OnboardingService,
    );

    const started = Date.now();
    const result = await desk.ingest({
      phone: "+971551234567",
      text: "Hi",
      channel: "simulator",
    });
    const elapsed = Date.now() - started;
    console.log(`WORST_CASE_REPLY_MS ${elapsed}`);
    expect(elapsed).toBeLessThan(4_500);
    expect(elapsed).toBeGreaterThan(2_500);
    expect(result).not.toBeNull();
    const reply = result?.messages.find((message) => message.direction === "out" && message.audience === "lead");
    expect(reply?.body.endsWith("Are you looking to buy or rent?")).toBe(true);

    const resetDb = memoryDb();
    const resetDesk = new DeskService(
      resetDb as unknown as PrismaService,
      {} as WhatsAppService,
      service(),
      {} as OnboardingService,
    );
    let sawFetch = false;
    globalThis.fetch = (input, init) => {
      sawFetch = true;
      queueMicrotask(() => resetDb.drop());
      return hang(input, init);
    };
    const dropped = await resetDesk.ingest({
      phone: "+971551234568",
      text: "Hi",
      channel: "simulator",
    });
    expect(sawFetch).toBe(true);
    expect(dropped).toBeNull();
    expect(resetDb.outboundCount()).toBe(0);
  });

  it("overlaps a hung extract and reply so 2500/1500 timeouts stay under 3.5s", async () => {
    process.env.GEMINI_REPLY_TIMEOUT_MS = "2500";
    process.env.GEMINI_EXTRACT_TIMEOUT_MS = "1500";
    process.env.GEMINI_REPLY_FALLBACK_MODEL = "";
    const gemini = service();
    const db = memoryDb();
    globalThis.fetch = (input, init) => hang(input, init);
    const desk = new DeskService(
      db as unknown as PrismaService,
      {} as WhatsAppService,
      gemini,
      {} as OnboardingService,
    );
    const started = Date.now();
    const result = await desk.ingest({
      phone: "+971551234569",
      text: "not interested",
      channel: "simulator",
    });
    const elapsed = Date.now() - started;
    console.log(`WORST_CASE_REPLY_MS_2500_1500 ${elapsed}`);
    expect(elapsed).toBeGreaterThan(2_000);
    expect(elapsed).toBeLessThan(3_500);
    const reply = result?.messages.find((message) => message.direction === "out" && message.audience === "lead");
    expect(reply?.body).toBe(
      "Understood, I'll stop here. Message Meridian Properties any time if a listing comes up again.",
    );
  });

  it("does not call the reply model twice when extraction keeps the same question", async () => {
    process.env.GEMINI_REPLY_TIMEOUT_MS = "4000";
    process.env.GEMINI_EXTRACT_TIMEOUT_MS = "3000";
    process.env.GEMINI_REPLY_FALLBACK_MODEL = "";
    const gemini = service();
    const db = memoryDb();
    const calls: Array<{ json: boolean }> = [];
    globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as {
        generationConfig?: { responseMimeType?: string };
      };
      const json = Boolean(body.generationConfig?.responseMimeType);
      calls.push({ json });
      if (json) {
        return geminiText(
          JSON.stringify({
            intent: null,
            budgetMinAed: 1_000_000,
            budgetMaxAed: 1_400_000,
            area: null,
            bedrooms: null,
            timeline: null,
            financing: null,
            purpose: null,
          }),
        );
      }
      return geminiText("Which area do you prefer?");
    };
    const desk = new DeskService(
      db as unknown as PrismaService,
      {} as WhatsAppService,
      gemini,
      {} as OnboardingService,
    );
    await desk.ingest({
      phone: "+971551239001",
      text: "Buy",
      selectionId: "intent:buy",
      channel: "simulator",
    });
    calls.length = 0;
    const result = await desk.ingest({
      phone: "+971551239001",
      text: "about 1.2 million",
      channel: "simulator",
    });
    expect(calls.filter((call) => !call.json)).toHaveLength(0);
    expect(calls.filter((call) => call.json)).toHaveLength(1);
    const reply = result?.messages.filter((message) => message.direction === "out").at(-1);
    expect(reply?.body).toBe("Which area do you prefer?");
  });

  it("starts a second reply only after the first finishes when the question changes", async () => {
    process.env.GEMINI_REPLY_TIMEOUT_MS = "4000";
    process.env.GEMINI_EXTRACT_TIMEOUT_MS = "3000";
    process.env.GEMINI_REPLY_FALLBACK_MODEL = "";
    const gemini = service();
    const db = memoryDb();
    const spans: Array<{ start: number; end: number }> = [];
    globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as {
        generationConfig?: { responseMimeType?: string };
      };
      const json = Boolean(body.generationConfig?.responseMimeType);
      if (json) {
        return geminiText(
          JSON.stringify({
            intent: null,
            budgetMinAed: 1_080_000,
            budgetMaxAed: 1_320_000,
            area: "JVC",
            bedrooms: null,
            timeline: null,
            financing: null,
            purpose: null,
          }),
        );
      }
      const start = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 40));
      spans.push({ start, end: Date.now() });
      return geminiText("Next question");
    };
    const desk = new DeskService(
      db as unknown as PrismaService,
      {} as WhatsAppService,
      gemini,
      {} as OnboardingService,
    );
    await desk.ingest({
      phone: "+971551239002",
      text: "Buy",
      selectionId: "intent:buy",
      channel: "simulator",
    });
    spans.length = 0;
    const result = await desk.ingest({
      phone: "+971551239002",
      text: "about 1.2 million",
      channel: "simulator",
    });
    expect(spans).toHaveLength(0);
    const reply = result?.messages.filter((message) => message.direction === "out").at(-1);
    expect(reply?.body).toBe("How many bedrooms do you need?");
    expect(reply?.body).not.toContain("Next question");
  });
});

describe("whatsapp delivery when nothing is sent", () => {
  it("stores not_sent when there is no connection and does not set firstReplyAt or a cost", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = memoryDb();
    const notes: string[] = [];
    const sends: string[] = [];
    const desk = new DeskService(
      db as unknown as PrismaService,
      {
        sendOutbound: async () => {
          sends.push("sent");
          return "wa";
        },
      } as unknown as WhatsAppService,
      new GeminiService(),
      { context: async () => null } as unknown as OnboardingService,
    );
    const log = (desk as unknown as { log: { warn: (message: unknown) => void; error: (message: unknown) => void } }).log;
    log.warn = (message) => notes.push(String(message));
    log.error = (message) => notes.push(String(message));

    const result = await desk.ingest({
      phone: "+971551110001",
      text: "Hi",
      channel: "whatsapp",
    });
    const reply = result?.messages.find((message) => message.direction === "out" && message.audience === "lead");
    expect(reply?.status).toBe("not_sent");
    expect(reply?.meta).toEqual({ reason: "no_whatsapp_connection", source: "engine" });
    expect(result?.messages.some((message) => message.audience === "manager")).toBe(false);
    expect(result?.firstReplyAt).toBeNull();
    expect(db.costCount()).toBe(0);
    expect(sends).toEqual([]);
    expect(notes.some((line) => line.includes("no_whatsapp_connection"))).toBe(true);
    expect(notes.join("\n")).not.toMatch(/EAA|\+971/);
  });

  it("stores a redacted reason when the send fails", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = memoryDb();
    const notes: string[] = [];
    const desk = new DeskService(
      db as unknown as PrismaService,
      {
        sendOutbound: async () => {
          throw new Error("upstream EAAsupersecrettoken rejected");
        },
      } as unknown as WhatsAppService,
      new GeminiService(),
      {
        context: async () => ({
          brokerageId: "1",
          phoneNumberId: "pnid",
          accessToken: "EAAsupersecrettoken",
          label: "line",
        }),
      } as unknown as OnboardingService,
    );
    const log = (desk as unknown as { log: { warn: (message: unknown) => void; error: (message: unknown) => void } }).log;
    log.warn = (message) => notes.push(String(message));
    log.error = (message) => notes.push(String(message));

    const result = await desk.ingest({
      phone: "+971551110002",
      text: "Hi",
      channel: "whatsapp",
    });
    const reply = result?.messages.find((message) => message.direction === "out" && message.audience === "lead");
    expect(reply?.status).toBe("not_sent");
    expect(reply?.status).not.toBe("sent");
    const meta = reply?.meta as { reason?: string; source?: string } | null;
    expect(meta?.source).toBe("engine");
    const reason = meta?.reason ?? "";
    expect(reason).toContain("[redacted]");
    expect(reason).not.toContain("EAAsupersecrettoken");
    expect(result?.firstReplyAt).toBeNull();
    const alert = result?.messages.find((message) => message.audience === "manager");
    expect(alert?.status).toBe("internal");
    expect(alert?.meta).toMatchObject({ reason: "send_failed", source: "engine", internal: true });
    expect(alert?.body).toContain("not sent");
    expect(db.costCount()).toBe(0);
    expect(notes.join("\n")).not.toContain("EAAsupersecrettoken");
    expect(notes.join("\n")).not.toContain("+971");
  });
});

describe("cost logging", () => {
  it("still returns the reply when a cost write throws", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = memoryDb();
    db.costEvent.create = async () => {
      throw new Error("disk full");
    };
    const notes: string[] = [];
    const desk = new DeskService(
      db as unknown as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      {} as OnboardingService,
    );
    const log = (desk as unknown as { log: { warn: (message: unknown) => void } }).log;
    log.warn = (message) => notes.push(String(message));
    const result = await desk.ingest({
      phone: "+971551110003",
      text: "Hi",
      channel: "simulator",
    });
    expect(result?.messages.some((message) => message.direction === "out")).toBe(true);
    expect(notes.some((line) => line.startsWith("Cost log failed"))).toBe(true);
    expect(notes.join("\n")).not.toContain("disk full");
  });

  it("does not throw when the conversation was deleted and the cost row hits a foreign key", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = memoryDb();
    db.costEvent.create = async () => {
      db.drop();
      const error = new Error("Foreign key constraint failed on the field: CostEvent_conversationId_fkey") as Error & {
        code: string;
      };
      error.code = "P2003";
      throw error;
    };
    const notes: string[] = [];
    const desk = new DeskService(
      db as unknown as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      {} as OnboardingService,
    );
    const log = (desk as unknown as { log: { warn: (message: unknown) => void } }).log;
    log.warn = (message) => notes.push(String(message));
    await expect(
      desk.ingest({
        phone: "+971551110004",
        text: "Hi",
        channel: "simulator",
      }),
    ).resolves.toBeNull();
    expect(notes.some((line) => line.includes("skipping a cost write"))).toBe(true);
  });

  it("still returns the reply when a cost write hits a foreign key and the conversation remains", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = memoryDb();
    db.costEvent.create = async () => {
      const error = new Error("Foreign key constraint failed on the field: CostEvent_conversationId_fkey") as Error & {
        code: string;
      };
      error.code = "P2003";
      throw error;
    };
    const notes: string[] = [];
    const desk = new DeskService(
      db as unknown as PrismaService,
      {} as WhatsAppService,
      new GeminiService(),
      {} as OnboardingService,
    );
    const log = (desk as unknown as { log: { warn: (message: unknown) => void } }).log;
    log.warn = (message) => notes.push(String(message));
    const result = await desk.ingest({
      phone: "+971551110005",
      text: "Hi",
      channel: "simulator",
    });
    expect(result?.messages.some((message) => message.direction === "out" && message.audience === "lead")).toBe(true);
    expect(notes.some((line) => line.includes("skipping a cost write"))).toBe(true);
    expect(notes.join("\n")).not.toContain("Foreign key");
    expect(notes.join("\n")).not.toContain("+971");
  });
});

function memoryDb() {
  const settings = {
    id: 1,
    brokerageName: "Meridian Properties",
    slaMinutes: 10,
    shadowMode: false,
    managerName: "Hana",
    managerPhone: "+971500000099",
    rrCursor: 0,
  };
  const agents = SEED_AGENTS.map((agent) => ({ ...agent }));
  const listings = SEED_LISTINGS.map((listing) => ({ ...listing, active: true }));
  const conversations = new Map<string, Record<string, unknown>>();
  const messages: Array<Record<string, unknown>> = [];
  const costs: Array<Record<string, unknown>> = [];

  function findConversation(where: { id?: string; leadPhone?: string }) {
    if (where.leadPhone) return conversations.get(where.leadPhone) ?? null;
    if (where.id) return [...conversations.values()].find((row) => row.id === where.id) ?? null;
    return null;
  }

  function missing(code: string) {
    const error = new Error(code) as Error & { code: string };
    error.code = code;
    return error;
  }

  return {
    drop() {
      conversations.clear();
    },
    costCount() {
      return costs.length;
    },
    outboundCount() {
      return messages.filter((message) => message.direction === "out").length;
    },
    building(ref: string) {
      return listings.find((row) => row.ref === ref)?.building;
    },
    setBuilding(ref: string, building: string) {
      const row = listings.find((item) => item.ref === ref);
      if (row) row.building = building;
    },
    price(ref: string) {
      return listings.find((row) => row.ref === ref)?.priceAed;
    },
    description(ref: string) {
      return listings.find((row) => row.ref === ref)?.description;
    },
    settings: {
      findUnique: async () => settings,
      findUniqueOrThrow: async () => settings,
      update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(settings, data),
    },
    agent: {
      count: async () => agents.length,
      findMany: async () => agents,
      createMany: async () => ({ count: 0 }),
    },
    listing: {
      count: async () => listings.length,
      findMany: async () => listings,
      findUnique: async ({ where }: { where: { ref: string } }) =>
        listings.find((row) => row.ref === where.ref) ?? null,
      createMany: async () => ({ count: 0 }),
      create: async ({ data }: { data: (typeof listings)[number] }) => {
        listings.push({ ...data, active: true });
        return data;
      },
      update: async ({ where, data }: { where: { ref: string }; data: Record<string, unknown> }) => {
        const row = listings.find((item) => item.ref === where.ref);
        if (!row) throw new Error("missing listing");
        Object.assign(row, data);
        return row;
      },
    },
    conversation: {
      findUnique: async ({
        where,
        include,
        select,
      }: {
        where: { id?: string; leadPhone?: string };
        include?: { messages?: boolean; costs?: boolean; assignedAgent?: boolean };
        select?: Record<string, boolean>;
      }) => {
        const row = findConversation(where);
        if (!row) return null;
        if (select) {
          const picked: Record<string, unknown> = {};
          for (const [key, on] of Object.entries(select)) if (on) picked[key] = row[key];
          return picked;
        }
        if (!include) return row;
        return {
          ...row,
          assignedAgent: agents.find((agent) => agent.id === row.assignedAgentId) ?? null,
          messages: messages.filter((message) => message.conversationId === row.id),
          costs: costs.filter((cost) => cost.conversationId === row.id),
        };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: `conv-${conversations.size + 1}`,
          firstInboundAt: null,
          firstReplyAt: null,
          handedOffAt: null,
          agentAckAt: null,
          slaAlertedAt: null,
          leadName: null,
          assignedAgentId: null,
          ...data,
        };
        conversations.set(String(data.leadPhone), row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = findConversation(where);
        if (!row) throw missing("P2025");
        Object.assign(row, data);
        return row;
      },
    },
    message: {
      findUnique: async () => null,
      findFirst: async ({
        where,
        orderBy,
      }: {
        where: { conversationId?: string; audience?: string; direction?: string };
        orderBy?: { createdAt?: "asc" | "desc" };
      }) => {
        const rows = messages
          .filter((message) => {
            if (where.conversationId && message.conversationId !== where.conversationId) return false;
            if (where.audience && message.audience !== where.audience) return false;
            if (where.direction && message.direction !== where.direction) return false;
            return true;
          })
          .sort((a, b) => {
            const delta = new Date(String(a.createdAt)).getTime() - new Date(String(b.createdAt)).getTime();
            return orderBy?.createdAt === "desc" ? -delta : delta;
          });
        return rows[0] ?? null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (!findConversation({ id: String(data.conversationId) })) throw missing("P2003");
        const row = { id: `msg-${messages.length + 1}`, createdAt: new Date(), ...data };
        messages.push(row);
        return row;
      },
    },
    costEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (!findConversation({ id: String(data.conversationId) })) throw missing("P2003");
        const row = {
          usd: 0,
          inputTokens: 0,
          outputTokens: 0,
          kind: "whatsapp",
          ...data,
        };
        costs.push(row);
        return row;
      },
    },
  };
}
