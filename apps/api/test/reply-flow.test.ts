import { afterEach, describe, expect, it } from "vitest";
import { SEED_AGENTS, SEED_LISTINGS } from "@sabbaq/core";
import { DeskService } from "../src/desk.service";
import { GeminiService } from "../src/gemini";
import type { OnboardingService } from "../src/onboarding";
import type { PrismaService } from "../src/prisma.service";
import type { WhatsAppService } from "../src/whatsapp";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_EXTRACT_TIMEOUT_MS;
  delete process.env.OPENAI_API_KEY;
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

type Row = Record<string, unknown>;

function flowDb() {
  const settings: Row = {
    id: 1,
    brokerageName: "Meridian Properties",
    slaMinutes: 10,
    shadowMode: false,
    managerName: "Hana",
    managerPhone: "+971500000099",
    rrCursor: 0,
    beforeMedianMinutes: 45,
    beforeUnansweredPct: 40,
    beforeSlowPct: 70,
    beforeLeadsPerMonth: 80,
    beforeCostPerLeadAed: 25,
  };
  const agents = SEED_AGENTS.map((agent) => ({ ...agent }));
  const listings = SEED_LISTINGS.map((listing) => ({ ...listing, active: true }));
  const conversations = new Map<string, Row>();
  const messages: Row[] = [];
  const costs: Row[] = [];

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
    settings: {
      findUnique: async () => settings,
      findUniqueOrThrow: async () => settings,
      update: async ({ data }: { data: Row }) => Object.assign(settings, data),
      create: async ({ data }: { data: Row }) => Object.assign(settings, data),
    },
    agent: {
      count: async () => agents.length,
      findMany: async () => agents,
      createMany: async () => ({ count: 0 }),
    },
    listing: {
      count: async () => listings.length,
      findMany: async () => listings.filter((row) => row.active),
      findUnique: async ({ where }: { where: { ref: string } }) => listings.find((row) => row.ref === where.ref) ?? null,
      createMany: async () => ({ count: 0 }),
      create: async ({ data }: { data: (typeof listings)[number] }) => {
        listings.push({ ...data, active: true });
        return data;
      },
      update: async ({ where, data }: { where: { ref: string }; data: Row }) => {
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
          const picked: Row = {};
          for (const [key, on] of Object.entries(select)) if (on) picked[key] = row[key];
          return picked;
        }
        if (!include) return row;
        return {
          ...row,
          assignedAgent: agents.find((agent) => agent.id === row.assignedAgentId) ?? null,
          messages: messages
            .filter((message) => message.conversationId === row.id)
            .sort((a, b) => new Date(String(a.createdAt)).getTime() - new Date(String(b.createdAt)).getTime()),
          costs: costs.filter((cost) => cost.conversationId === row.id),
        };
      },
      findMany: async (args?: { where?: Row; include?: { assignedAgent?: boolean } }) => {
        const where = args?.where;
        let rows = [...conversations.values()];
        if (where) {
          const handed = where.handedOffAt as { not?: null } | undefined;
          if (handed && typeof handed === "object" && "not" in handed) {
            rows = rows.filter((row) => (handed.not === null ? row.handedOffAt != null : row.handedOffAt == null));
          }
          if ("agentAckAt" in where && where.agentAckAt === null) rows = rows.filter((row) => row.agentAckAt == null);
          if ("slaAlertedAt" in where && where.slaAlertedAt === null) rows = rows.filter((row) => row.slaAlertedAt == null);
        }
        if (!args?.include?.assignedAgent) return rows;
        return rows.map((row) => ({
          ...row,
          assignedAgent: agents.find((agent) => agent.id === row.assignedAgentId) ?? null,
        }));
      },
      create: async ({ data }: { data: Row }) => {
        const row: Row = {
          id: `conv-${conversations.size + 1}`,
          firstInboundAt: null,
          firstReplyAt: null,
          handedOffAt: null,
          agentAckAt: null,
          slaAlertedAt: null,
          leadName: null,
          assignedAgentId: null,
          status: "new",
          language: "en",
          ...data,
        };
        conversations.set(String(data.leadPhone), row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Row }) => {
        const row = findConversation(where);
        if (!row) throw missing("P2025");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: { id?: string; slaAlertedAt?: Date | null }; data: Row }) => {
        let count = 0;
        for (const row of conversations.values()) {
          if (where.id && row.id !== where.id) continue;
          if ("slaAlertedAt" in where && where.slaAlertedAt === null && row.slaAlertedAt != null) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      },
    },
    message: {
      findUnique: async ({ where }: { where: { waMessageId?: string } }) =>
        where.waMessageId ? messages.find((message) => message.waMessageId === where.waMessageId) ?? null : null,
      findFirst: async ({ where = {}, orderBy }: { where?: Row; orderBy?: { createdAt?: "asc" | "desc" } }) => {
        const rows = messages
          .filter((message) => {
            if (where.id && message.id !== where.id) return false;
            if (where.status && message.status !== where.status) return false;
            if (where.conversationId && message.conversationId !== where.conversationId) return false;
            if (where.audience && message.audience !== where.audience) return false;
            if (where.direction && message.direction !== where.direction) return false;
            if (where.phone && message.phone !== where.phone) return false;
            return true;
          })
          .sort((a, b) => {
            const delta = new Date(String(a.createdAt)).getTime() - new Date(String(b.createdAt)).getTime();
            return orderBy?.createdAt === "desc" ? -delta : delta;
          });
        return rows[0] ?? null;
      },
      create: async ({ data }: { data: Row }) => {
        if (!findConversation({ id: String(data.conversationId) })) throw missing("P2003");
        const row: Row = { id: `msg-${messages.length + 1}`, createdAt: new Date(), ...data };
        messages.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Row }) => {
        const row = messages.find((message) => message.id === where.id);
        if (!row) throw missing("P2025");
        Object.assign(row, data);
        return row;
      },
    },
    costEvent: {
      create: async ({ data }: { data: Row }) => {
        if (!findConversation({ id: String(data.conversationId) })) throw missing("P2003");
        const row = { usd: 0, inputTokens: 0, outputTokens: 0, kind: "whatsapp", ...data };
        costs.push(row);
        return row;
      },
    },
  };
}

function leadOut(conversation: { messages?: Row[] } | null | undefined) {
  return (conversation?.messages ?? []).filter((message) => message.audience === "lead" && message.direction === "out");
}

function deskOf(
  db: ReturnType<typeof flowDb>,
  llm: GeminiService | object,
  whatsapp?: Partial<WhatsAppService>,
  onboarding?: Partial<OnboardingService>,
) {
  return new DeskService(
    db as unknown as PrismaService,
    {
      sendOutbound: async () => "wa",
      sendTemplate: async () => "tpl",
      ...whatsapp,
    } as unknown as WhatsAppService,
    llm as never,
    {
      context: async () => ({ brokerageId: "1", phoneNumberId: "pn", accessToken: "token", label: "line" }),
      approvedTemplate: async () => true,
      markTokenInvalid: async () => undefined,
      ...onboarding,
    } as unknown as OnboardingService,
  );
}

describe("reply flow", () => {
  it("sends an AI reply, hands the lead off, then alerts the manager when the SLA is missed", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = flowDb();
    const sends: Array<{ to: string; text: string; kind: string }> = [];
    const desk = deskOf(db, new GeminiService(), {
      sendOutbound: async (_ctx, to, outbound) => {
        sends.push({ to: String(to), text: outbound.text, kind: "text" });
        return `wa-${sends.length}`;
      },
      sendTemplate: async (_ctx, to, name) => {
        sends.push({ to: String(to), text: name, kind: "template" });
        return `tpl-${sends.length}`;
      },
    });

    const result = await desk.ingest({
      phone: "+971551120001",
      text: "I want to talk to an agent",
      channel: "whatsapp",
    });
    const reply = leadOut(result);
    expect(reply).toHaveLength(1);
    expect(reply[0]?.status).toBe("sent");
    expect(reply[0]?.meta).toMatchObject({ source: "ai" });
    expect(result?.status).toBe("handed_off");
    expect(result?.handedOffAt).toBeTruthy();
    expect(result?.firstReplyAt).toBeTruthy();
    expect(result?.agentAckAt ?? null).toBeNull();
    const agentCard = result?.messages.find((message) => message.audience === "agent" && message.direction === "out");
    expect(agentCard?.status).toBe("sent");
    expect(agentCard?.meta).toMatchObject({ source: "template" });
    expect(sends.filter((send) => send.to === "+971551120001" && send.kind === "text")).toHaveLength(1);
    expect(sends.some((send) => send.kind === "template" && send.text === "lead_assigned_v1")).toBe(true);

    await db.conversation.update({
      where: { id: String(result?.id) },
      data: { handedOffAt: new Date(Date.now() - 30 * 60_000), agentAckAt: null, slaAlertedAt: null },
    });
    await db.message.create({
      data: {
        conversationId: result?.id,
        audience: "manager",
        phone: "+971500000099",
        direction: "in",
        body: "ready",
        kind: "text",
        status: "received",
      },
    });
    const sla = await desk.runSlaCheck();
    expect(sla.alerts).toBe(1);
    const alert = sends.find((send) => send.to === "+971500000099" && send.kind === "text");
    expect(alert?.text).toContain("SLA alert");
    expect(alert?.text).toContain("+971551120001");
    const stored = await desk.getConversation(String(result?.id));
    expect(stored.slaAlertedAt).toBeTruthy();
    expect(stored.messages.some((message) => message.audience === "manager" && message.body.includes("SLA alert"))).toBe(true);
  });

  it("hands off an Arabic request for the agent", async () => {
    delete process.env.GEMINI_API_KEY;
    const desk = deskOf(flowDb(), new GeminiService());
    const result = await desk.ingest({
      phone: "+971551120002",
      text: "ابي اكلم الوكيل عن الشقة في دبي",
      channel: "simulator",
    });
    expect(result?.status).toBe("handed_off");
    expect(result?.language).toBe("ar");
    const reply = leadOut(result)[0];
    expect(reply?.status).toBe("sent");
    expect(reply?.meta).toMatchObject({ source: "ai" });
    expect(String(reply?.body)).toMatch(/[\u0600-\u06FF]/);
  });

  it("keeps the original AI draft when an approval edits the text", async () => {
    delete process.env.GEMINI_API_KEY;
    const desk = deskOf(flowDb(), new GeminiService());
    await desk.updateSettings({ shadowMode: true });
    const drafted = await desk.ingest({
      phone: "+971551120003",
      text: "Hi",
      channel: "simulator",
    });
    const draft = leadOut(drafted)[0];
    expect(draft?.status).toBe("draft");
    expect(draft?.meta).toMatchObject({ source: "ai", draft: draft?.body });
    const original = String(draft?.body);
    const approved = await desk.approve(String(drafted?.id), String(draft?.id), "Please call the office");
    const sent = leadOut(approved).find((message) => message.id === draft?.id);
    expect(sent?.body).toBe("Please call the office");
    expect(sent?.status).toBe("sent");
    expect(sent?.meta).toEqual({ source: "approval", draft: original });
    expect(approved.firstReplyAt).toBeTruthy();
  });

  it("tags a dashboard reply as human", async () => {
    delete process.env.GEMINI_API_KEY;
    const desk = deskOf(flowDb(), new GeminiService());
    const opened = await desk.ingest({
      phone: "+971551120004",
      text: "Hi",
      channel: "simulator",
    });
    const replied = await desk.agentReply(String(opened?.id), "I'll call you shortly");
    const human = leadOut(replied).find((message) => message.body === "I'll call you shortly");
    expect(human?.status).toBe("sent");
    expect(human?.meta).toEqual({ source: "human" });
  });

  it("sends the engine reply and alerts the manager when the model times out", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    const plain = deskOf(flowDb(), new GeminiService());
    const expected = await plain.ingest({ phone: "+971551120005", text: "Hi", channel: "simulator" });

    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_EXTRACT_TIMEOUT_MS = "400";
    globalThis.fetch = hang;
    const desk = deskOf(flowDb(), new GeminiService());
    const started = Date.now();
    const result = await desk.ingest({ phone: "+971551120006", text: "Hi", channel: "simulator" });
    expect(Date.now() - started).toBeLessThan(1_500);
    const reply = leadOut(result)[0];
    expect(reply?.body).toBe(leadOut(expected)[0]?.body);
    expect(reply?.meta).toMatchObject({ source: "fallback" });
    expect(reply?.status).toBe("sent");
    const alert = result?.messages.find((message) => message.audience === "manager");
    expect(alert?.meta).toMatchObject({ reason: "llm_fallback", source: "ai" });
    expect(alert?.body).toContain("fixed reply");
  });

  it("sends the engine reply and alerts the manager when the model throws", async () => {
    delete process.env.GEMINI_API_KEY;
    const plain = deskOf(flowDb(), new GeminiService());
    const expected = await plain.ingest({ phone: "+971551120007", text: "Hi", channel: "simulator" });
    const desk = deskOf(flowDb(), {
      configured: true,
      replyTimeoutMs: 1_000,
      extractTimeoutMs: 1_000,
      extract: async () => {
        throw new Error("llm down");
      },
      polish: async () => {
        throw new Error("llm down");
      },
    });
    const result = await desk.ingest({ phone: "+971551120008", text: "Hi", channel: "simulator" });
    const reply = leadOut(result)[0];
    expect(reply?.body).toBe(leadOut(expected)[0]?.body);
    expect(reply?.meta).toMatchObject({ source: "fallback" });
    expect(result?.messages.some((message) => (message.meta as { reason?: string } | null)?.reason === "llm_fallback")).toBe(
      true,
    );
  });
});
