import { BadRequestException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_OPT_OUT_EN, SEED_AGENTS, SEED_LISTINGS } from "@sabbaq/core";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { WhatsappUnauthorizedError, type WhatsAppService } from "../src/modules/whatsapp/whatsapp";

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
      findMany: async ({ where }: { where?: Row }) =>
        messages.filter((message) => {
          if (!where) return true;
          if (where.conversationId && message.conversationId !== where.conversationId) return false;
          if (where.audience && message.audience !== where.audience) return false;
          if (where.direction && message.direction !== where.direction) return false;
          const status = where.status as { in?: string[] } | undefined;
          if (status?.in && !status.in.includes(String(message.status))) return false;
          return true;
        }),
      update: async ({ where, data }: { where: { id: string }; data: Row }) => {
        const row = messages.find((message) => message.id === where.id);
        if (!row) throw missing("P2025");
        Object.assign(row, data);
        return row;
      },
    },
    messages,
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
    expect(reply[0]?.meta).toMatchObject({ source: "engine" });
    expect(result?.status).toBe("handed_off");
    expect(result?.handedOffAt).toBeTruthy();
    expect(result?.firstReplyAt).toBeTruthy();
    expect(result?.agentAckAt ?? null).toBeNull();
    const agentCard = result?.messages.find((message) => message.audience === "agent" && message.direction === "out");
    expect(agentCard?.status).toBe("sent");
    expect(agentCard?.meta).toMatchObject({ source: "template" });
    expect(sends.filter((send) => send.to === "+971551120001" && send.kind === "text")).toHaveLength(1);
    expect(sends.some((send) => send.kind === "template" && send.text === "lead_assigned_v2")).toBe(true);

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
    expect(stored.assignedAgent?.name ?? stored.state.agentName).toBe("Layla Hassan");
    expect(sends.filter((send) => send.kind === "template")).toEqual([
      expect.objectContaining({ to: "+971500000001", text: "lead_assigned_v2", kind: "template" }),
    ]);
    expect(sends.some((send) => send.to === "+971500000002")).toBe(false);
    expect(stored.messages.some((message) => String(message.body).includes("New lead"))).toBe(false);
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
    expect(reply?.meta).toMatchObject({ source: "engine" });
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
    expect(draft?.meta).toMatchObject({ source: "engine", draft: draft?.body });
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

  it("keeps an extraction timeout tagged ai and does not alert", async () => {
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
    expect(reply?.meta).toMatchObject({ source: "ai" });
    expect(result?.messages.some((message) => message.audience === "manager")).toBe(false);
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
    const alert = result?.messages.find((message) => message.audience === "manager");
    expect(alert?.status).toBe("internal");
    expect(alert?.meta).toMatchObject({ reason: "llm_fallback", internal: true });
    expect(alert?.body).toContain("A fixed reply was sent.");
  });

  it("does not alert when only extraction fails and the reply lane succeeds", async () => {
    const desk = deskOf(flowDb(), {
      configured: true,
      circuitOpen: false,
      replyTimeoutMs: 1_000,
      extractTimeoutMs: 1_000,
      extract: async () => ({
        patch: {},
        usage: usage("extract", "gemini_timeout"),
      }),
      polish: async (outbound: { text: string }) => ({
        text: outbound.text,
        usage: usage("reply", "gemini_ok"),
      }),
    });
    const result = await desk.ingest({ phone: "+971551120009", text: "Hi", channel: "simulator" });
    expect(leadOut(result)[0]?.meta).toMatchObject({ source: "ai" });
    expect(result?.messages.some((message) => message.audience === "manager")).toBe(false);
  });

  it("alerts with a draft outcome when the reply lane fails in shadow mode", async () => {
    const desk = deskOf(flowDb(), {
      configured: true,
      circuitOpen: false,
      replyTimeoutMs: 1_000,
      extractTimeoutMs: 1_000,
      extract: async () => ({ patch: {}, usage: null }),
      polish: async (outbound: { text: string }) => ({
        text: outbound.text,
        usage: usage("reply", "openai_http_error"),
      }),
    });
    await desk.updateSettings({ shadowMode: true });
    const result = await desk.ingest({ phone: "+971551120010", text: "Hi", channel: "simulator" });
    expect(leadOut(result)[0]?.status).toBe("draft");
    expect(leadOut(result)[0]?.meta).toMatchObject({ source: "fallback" });
    const alert = result?.messages.find((message) => message.audience === "manager");
    expect(alert?.body).toContain("saved as a draft");
    expect(alert?.status).toBe("internal");
  });

  it("tags an open circuit and a STOP confirmation as engine", async () => {
    const blocked = deskOf(flowDb(), {
      configured: true,
      circuitOpen: true,
      replyTimeoutMs: 1_000,
      extractTimeoutMs: 1_000,
      extract: async () => ({ patch: {}, usage: null }),
      polish: async (outbound: { text: string }) => ({ text: `${outbound.text} polished`, usage: null }),
    });
    const held = await blocked.ingest({ phone: "+971551120011", text: "Hi", channel: "simulator" });
    expect(leadOut(held)[0]?.meta).toMatchObject({ source: "engine" });
    expect(held?.messages.some((message) => message.audience === "manager")).toBe(false);

    const desk = deskOf(flowDb(), {
      configured: true,
      circuitOpen: false,
      replyTimeoutMs: 1_000,
      extractTimeoutMs: 1_000,
      extract: async () => ({ patch: {}, usage: null }),
      polish: async (outbound: { text: string }) => ({ text: outbound.text, usage: usage("reply", "gemini_ok") }),
    });
    const stopped = await desk.ingest({ phone: "+971551120012", text: "STOP", channel: "simulator" });
    const reply = leadOut(stopped).at(-1);
    expect(reply?.body).toBe(DEFAULT_OPT_OUT_EN);
    expect(reply?.meta).toMatchObject({ source: "engine" });
  });

  it("still stores not_sent and the alert when marking the token invalid throws", async () => {
    const desk = deskOf(
      flowDb(),
      new GeminiService(),
      {
        sendOutbound: async () => {
          throw new WhatsappUnauthorizedError("brokerage");
        },
      },
      {
        markTokenInvalid: async () => {
          throw new Error("token table down");
        },
      },
    );
    const result = await desk.ingest({ phone: "+971551120013", text: "Hi", channel: "whatsapp" });
    const reply = leadOut(result)[0];
    expect(reply?.status).toBe("not_sent");
    const alert = result?.messages.find((message) => (message.meta as { reason?: string } | null)?.reason === "send_failed");
    expect(alert?.status).toBe("internal");
    expect(alert?.meta).toMatchObject({ internal: true });
  });

  it("clears firstReplyAt and alerts when Meta later reports the first reply failed", async () => {
    const db = flowDb();
    const desk = deskOf(db, new GeminiService());
    const opened = await desk.ingest({ phone: "+971551120014", text: "Hi", channel: "simulator" });
    expect(opened?.firstReplyAt).toBeTruthy();
    const reply = leadOut(opened)[0];
    await db.message.update({ where: { id: String(reply?.id) }, data: { waMessageId: "wamid-fail", status: "sent" } });
    await desk.applyStatus({
      kind: "status",
      phoneNumberId: "pn",
      waMessageId: "wamid-fail",
      status: "failed",
      recipient: "+971551120014",
      timestamp: null,
      billable: null,
      category: null,
      pricingModel: null,
      waConversationId: null,
      expiration: null,
      errorCode: "131026",
    });
    const stored = await desk.getConversation(String(opened?.id));
    expect(stored.firstReplyAt).toBeNull();
    expect(leadOut(stored).find((message) => message.id === reply?.id)?.status).toBe("failed");
    const alert = stored.messages.find((message) => (message.meta as { reason?: string } | null)?.reason === "send_failed");
    expect(alert?.status).toBe("internal");
    expect(alert?.body).toContain("meta_131026");
    expect(alert?.meta).toMatchObject({ internal: true });

    await db.message.create({
      data: {
        conversationId: opened?.id,
        audience: "lead",
        phone: "+971551120014",
        direction: "out",
        body: "Still there",
        kind: "text",
        status: "sent",
        waMessageId: "wamid-ok",
      },
    });
    await db.conversation.update({ where: { id: String(opened?.id) }, data: { firstReplyAt: new Date() } });
    await db.message.update({ where: { id: String(reply?.id) }, data: { status: "sent" } });
    await desk.applyStatus({
      kind: "status",
      phoneNumberId: "pn",
      waMessageId: "wamid-fail",
      status: "failed",
      recipient: "+971551120014",
      timestamp: null,
      billable: null,
      category: null,
      pricingModel: null,
      waConversationId: null,
      expiration: null,
      errorCode: null,
    });
    const kept = await desk.getConversation(String(opened?.id));
    expect(kept.firstReplyAt).toBeTruthy();
  });

  it("writes the fallback alert in Arabic for an Arabic lead", async () => {
    const desk = deskOf(flowDb(), {
      configured: true,
      circuitOpen: false,
      replyTimeoutMs: 1_000,
      extractTimeoutMs: 1_000,
      extract: async () => ({ patch: {}, usage: null }),
      polish: async (outbound: { text: string }) => ({
        text: outbound.text,
        usage: usage("reply", "gemini_timeout"),
      }),
    });
    const result = await desk.ingest({
      phone: "+971551120015",
      text: "ابي اكلم الوكيل عن الشقة في دبي",
      channel: "simulator",
    });
    expect(result?.language).toBe("ar");
    const alert = result?.messages.find((message) => (message.meta as { reason?: string } | null)?.reason === "llm_fallback");
    expect(alert?.body).toContain("أُرسل رد ثابت");
    expect(alert?.status).toBe("internal");
  });

  it("does not send a second WhatsApp reply when reply_started is already stored", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = flowDb();
    let sends = 0;
    const desk = deskOf(db, new GeminiService(), {
      sendOutbound: async () => {
        sends += 1;
        return `wa-${sends}`;
      },
    });
    await desk.ingest({
      phone: "+971551120021",
      text: "I want to talk to an agent",
      channel: "whatsapp",
      waMessageId: "wamid.once",
    });
    expect(sends).toBe(1);
    const outbound = db.messages.find((row) => row.audience === "lead" && row.direction === "out");
    expect(outbound?.meta).toMatchObject({ replyFor: "wamid.once", replySlot: 0 });
    const inbound = db.messages.findIndex((row) => row.waMessageId === "wamid.once");
    expect(inbound).toBeGreaterThanOrEqual(0);
    db.messages.splice(inbound, 1);
    await desk.ingest({
      phone: "+971551120021",
      text: "I want to talk to an agent",
      channel: "whatsapp",
      waMessageId: "wamid.once",
    });
    expect(sends).toBe(1);
  });

  it("refuses free-form sends at 23:59 and 24:01 and templates the lead's real details", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = flowDb();
    const sends: Array<{ to: string; text: string; kind: string; params?: string[] }> = [];
    const desk = deskOf(db, new GeminiService(), {
      sendOutbound: async (_ctx, to, outbound) => {
        sends.push({ to: String(to), text: outbound.text, kind: "text" });
        return `wa-${sends.length}`;
      },
      sendTemplate: async (_ctx, to, name, _language, params) => {
        sends.push({ to: String(to), text: name, kind: "template", params });
        return `tpl-${sends.length}`;
      },
    });
    const opened = await desk.ingest({
      phone: "+971551120088",
      text: "I want to talk to an agent about JVC",
      channel: "whatsapp",
      profileName: "Amina Al Farsi",
    });
    const assignment = sends.find((send) => send.kind === "template" && send.text === "lead_assigned_v2");
    expect(assignment?.params?.join(" ")).toContain("Amina Al Farsi");
    expect(assignment?.params?.join(" ")).toContain("/leads/");
    expect(assignment?.params?.join(" ")).not.toMatch(/\{\{|\[name\]|\[link\]|\[Listing/i);
    expect(sends.some((send) => send.kind === "text" && send.to !== "+971551120088")).toBe(false);

    const textBefore = sends.filter((send) => send.kind === "text").length;
    await db.conversation.update({
      where: { id: String(opened?.id) },
      data: { lastInboundAt: new Date(Date.now() - (23 * 60 + 59) * 60_000) },
    });
    await expect(desk.agentReply(String(opened?.id), "I will call you shortly")).rejects.toBeInstanceOf(BadRequestException);
    expect(sends.filter((send) => send.kind === "text")).toHaveLength(textBefore);

    await db.conversation.update({
      where: { id: String(opened?.id) },
      data: { lastInboundAt: new Date(Date.now() - (24 * 60 + 1) * 60_000) },
    });
    await expect(desk.agentReply(String(opened?.id), "Still free-form")).rejects.toThrow(/window closed, template only/i);
    const templatesBefore = sends.filter((send) => send.kind === "template").length;
    await expect(desk.agentReply(String(opened?.id), "Please follow-up tomorrow")).rejects.toThrow(/window closed, template only/i);
    await expect(desk.agentReply(String(opened?.id), "متابعة على العقار")).rejects.toThrow(/window closed, template only/i);
    expect(sends.filter((send) => send.kind === "template")).toHaveLength(templatesBefore);
    expect(sends.some((send) => send.text === "lead_followup_v2")).toBe(false);
    const refused = await desk.getConversation(String(opened?.id));
    expect(refused.agentAckAt ?? null).toBeNull();
    expect(refused.messages.some((message) => String(message.body).includes("Please follow-up tomorrow"))).toBe(false);
    const templatesBeforeReminder = sends.filter((send) => send.text === "viewing_reminder_v2").length;
    const skipped = await desk.sendFollowUp(String(opened?.id), "viewing_reminder");
    expect(skipped).toEqual({ sent: false, status: "skipped", body: "" });
    expect(sends.filter((send) => send.text === "viewing_reminder_v2")).toHaveLength(templatesBeforeReminder);

    const current = await desk.getConversation(String(opened?.id));
    const viewing = { slotId: "slot:20261010T1100", labelEn: "ignored", labelAr: "ignored" };
    await db.conversation.update({
      where: { id: String(opened?.id) },
      data: { state: { ...current.state, viewing: { ...viewing, status: "pending" } } },
    });
    const pending = await desk.sendFollowUp(String(opened?.id), "viewing_reminder");
    expect(pending.status).toBe("skipped");

    await db.conversation.update({
      where: { id: String(opened?.id) },
      data: { state: { ...current.state, viewing: { ...viewing, status: "confirmed" } } },
    });
    const stale = await desk.sendFollowUp(String(opened?.id), "viewing_reminder");
    expect(stale.status).toBe("skipped");
    expect(sends.filter((send) => send.text === "viewing_reminder_v2")).toHaveLength(templatesBeforeReminder);

    const startsAt = "2026-10-10T11:00:00+04:00";
    await db.conversation.update({
      where: { id: String(opened?.id) },
      data: { state: { ...current.state, viewing: { ...viewing, status: "confirmed", startsAt } } },
    });
    const follow = await desk.sendFollowUp(String(opened?.id), "viewing_reminder");
    expect(follow.status).toBe("sent");
    const reminder = sends.find((send) => send.text === "viewing_reminder_v2");
    expect(reminder?.params?.[0]).toBe("Amina Al Farsi");
    expect(reminder?.params?.[3]).toBe("Saturday 10 October at 11:00");
    expect(reminder?.params?.[3]).not.toMatch(/GST|tomorrow|Not shared yet/i);
    expect(reminder?.params?.join(" ")).not.toMatch(/\{\{|\[name\]|\[Listing/i);
    expect(follow.body).toContain("Amina Al Farsi");
    expect(follow.body).toContain("Saturday 10 October at 11:00");
    expect(follow.body).not.toContain("{{");

    await db.conversation.update({
      where: { id: String(opened?.id) },
      data: {
        language: "ar",
        state: { ...current.state, language: "ar", viewing: { ...viewing, status: "confirmed", startsAt } },
      },
    });
    const arabic = await desk.sendFollowUp(String(opened?.id), "viewing_reminder");
    expect(arabic.status).toBe("sent");
    expect(arabic.body).toContain("السبت، 10 أكتوبر في 11:00");
  });

  it("stops the assistant after takeover and sends nothing to an opted-out lead", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = flowDb();
    const desk = deskOf(db, new GeminiService());
    const opened = await desk.ingest({ phone: "+971551120089", text: "Hi", channel: "simulator" });
    const taken = await desk.setHumanHandoff(String(opened?.id), "take");
    expect(taken?.state.humanHeld).toBe(true);
    expect(taken?.handedOffAt).toBeTruthy();
    const before = (taken?.messages ?? []).filter((message) => message.audience === "lead" && message.direction === "out").length;
    expect((taken?.messages ?? []).some((message) => String(message.body).includes("has this chat now"))).toBe(true);
    const again = await desk.setHumanHandoff(String(opened?.id), "take");
    expect(again?.state.humanHeld).toBe(true);
    expect((again?.messages ?? []).filter((message) => String(message.body).includes("has this chat now"))).toHaveLength(1);
    const later = await desk.ingest({ phone: "+971551120089", text: "What is the price?", channel: "simulator" });
    const after = (later?.messages ?? []).filter((message) => message.audience === "lead" && message.direction === "out").length;
    expect(after).toBe(before);
    const returned = await desk.setHumanHandoff(String(opened?.id), "return");
    expect(returned?.state.humanHeld).toBe(false);

    const stopped = await desk.ingest({ phone: "+971551120090", text: "STOP", channel: "simulator" });
    const outs = (stopped?.messages ?? []).filter((message) => message.audience === "lead" && message.direction === "out").length;
    const held = await desk.setHumanHandoff(String(stopped?.id), "take");
    expect(held?.state.humanHeld).toBe(true);
    expect(held?.state.optedOut).toBe(true);
    expect((held?.messages ?? []).filter((message) => message.audience === "lead" && message.direction === "out")).toHaveLength(outs);
    expect((held?.messages ?? []).some((message) => String(message.body).includes("took over"))).toBe(true);
  });

  it("sends viewing_reminder_v2 once and skips a cancelled or opted-out viewing", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = flowDb();
    const sends: Array<{ text: string; kind: string; params?: string[] }> = [];
    const desk = deskOf(db, new GeminiService(), {
      sendTemplate: async (_ctx, _to, name, _language, params) => {
        sends.push({ text: name, kind: "template", params });
        return `tpl-${sends.length}`;
      },
    });
    const startsAt = "2026-10-10T11:00:00+04:00";
    const viewing = { slotId: "slot:20261010T1100", labelEn: "ignored", labelAr: "ignored", status: "confirmed", startsAt };

    async function open(phone: string) {
      const opened = await desk.ingest({ phone, text: "I want a viewing", channel: "whatsapp", profileName: "Noura" });
      const id = String(opened?.id);
      await db.conversation.update({
        where: { id },
        data: { lastInboundAt: new Date(Date.now() - 25 * 60 * 60_000) },
      });
      return id;
    }

    const id = await open("+971551120091");
    const current = await desk.getConversation(id);
    await db.conversation.update({
      where: { id },
      data: { state: { ...current.state, viewing } },
    });
    const before = sends.filter((send) => send.text === "viewing_reminder_v2").length;
    const daytime = new Date("2026-10-08T06:00:00Z");
    const first = await desk.sendScheduledViewingReminder(id, startsAt, daytime);
    expect(first.status).toBe("sent");
    const reminder = sends.find((send) => send.text === "viewing_reminder_v2");
    expect(reminder?.params?.join(" ")).toContain("Saturday 10 October at 11:00");
    const second = await desk.sendScheduledViewingReminder(id, startsAt, daytime);
    expect(second.status).toBe("skipped");
    expect(sends.filter((send) => send.text === "viewing_reminder_v2")).toHaveLength(before + 1);
    const stored = await db.conversation.findUnique({ where: { id } });
    expect(stored?.viewingReminderFor).toBe(startsAt);

    const cancelledId = await open("+971551120092");
    const cancelled = await desk.getConversation(cancelledId);
    await db.conversation.update({
      where: { id: cancelledId },
      data: { state: { ...cancelled.state, viewing: { ...viewing, status: "declined" } } },
    });
    const skippedCancel = await desk.sendScheduledViewingReminder(cancelledId, startsAt, daytime);
    expect(skippedCancel).toEqual({ sent: false, status: "skipped", body: "" });

    const optedId = await open("+971551120093");
    const opted = await desk.getConversation(optedId);
    await db.conversation.update({
      where: { id: optedId },
      data: { state: { ...opted.state, optedOut: true, viewing } },
    });
    const skippedOpt = await desk.sendScheduledViewingReminder(optedId, startsAt, daytime);
    expect(skippedOpt).toMatchObject({ sent: false, status: "not_sent", reason: "opted_out" });
    const optedAgain = await desk.sendScheduledViewingReminder(optedId, startsAt, daytime);
    expect(optedAgain).toMatchObject({ sent: false, status: "skipped" });
    expect(sends.filter((send) => send.text === "viewing_reminder_v2")).toHaveLength(before + 1);
  });

  it("sends the filled reminder when the window is open and the template when it is closed", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = flowDb();
    const sends: Array<{ text: string; kind: string; params?: string[] }> = [];
    const desk = deskOf(db, new GeminiService(), {
      sendOutbound: async (_ctx, _to, outbound) => {
        sends.push({ text: outbound.text, kind: "text" });
        return `wa-${sends.length}`;
      },
      sendTemplate: async (_ctx, _to, name, _language, params) => {
        sends.push({ text: name, kind: "template", params });
        return `tpl-${sends.length}`;
      },
    });
    const startsAt = "2026-10-10T11:00:00+04:00";
    const viewing = {
      slotId: "slot:20261010T1100",
      labelEn: "ignored",
      labelAr: "ignored",
      status: "confirmed" as const,
      startsAt,
    };

    async function book(phone: string, language: "en" | "ar", inboundAgeMs: number) {
      const opened = await desk.ingest({
        phone,
        text: "I want a viewing",
        channel: "whatsapp",
        profileName: "Noura",
      });
      const id = String(opened?.id);
      const current = await desk.getConversation(id);
      await db.conversation.update({
        where: { id },
        data: {
          language,
          lastInboundAt: new Date(Date.now() - inboundAgeMs),
          assignedAgentId: "agent_layla",
          state: {
            ...current.state,
            language,
            agentId: "agent_layla",
            agentName: "Layla Hassan",
            offeredListingRefs: ["JVC-S-2-01"],
            viewing,
          },
        },
      });
      return id;
    }

    const openId = await book("+971551120094", "en", 60_000);
    const open = await desk.sendFollowUp(openId, "viewing_reminder");
    expect(open.status).toBe("sent");
    expect(open.body).toContain("Noura");
    expect(open.body).toContain("Layla Hassan");
    expect(open.body).toContain("2 bed in Palm Vista Tower");
    expect(open.body).toContain("Saturday 10 October at 11:00");
    expect(open.body).not.toBe("viewing reminder");
    expect(sends.at(-1)).toMatchObject({ kind: "text" });
    expect(sends.at(-1)?.text).toBe(open.body);

    const closedId = await book("+971551120095", "en", 25 * 60 * 60_000);
    const closed = await desk.sendFollowUp(closedId, "viewing_reminder");
    expect(closed.status).toBe("sent");
    expect(closed.body).toContain("Noura");
    expect(closed.body).toContain("Layla Hassan");
    expect(closed.body).toContain("2 bed in Palm Vista Tower");
    expect(closed.body).toContain("Saturday 10 October at 11:00");
    expect(closed.body).not.toBe("viewing reminder");
    const template = sends.find((send) => send.text === "viewing_reminder_v2");
    expect(template?.kind).toBe("template");
    expect(template?.params).toEqual(["Noura", "Layla Hassan", "2 bed in Palm Vista Tower", "Saturday 10 October at 11:00"]);

    const arabicId = await book("+971551120096", "ar", 60_000);
    const arabic = await desk.sendFollowUp(arabicId, "viewing_reminder");
    expect(arabic.status).toBe("sent");
    expect(arabic.body).toContain("Layla Hassan");
    expect(arabic.body).toContain("2 bed in Palm Vista Tower");
    expect(arabic.body).toContain("السبت، 10 أكتوبر في 11:00");
    expect(arabic.body).not.toBe("تذكير بالمعاينة");
  });

  it("still sends the viewing reminder while an agent holds the chat", async () => {
    delete process.env.GEMINI_API_KEY;
    const db = flowDb();
    const desk = deskOf(db, new GeminiService());
    const startsAt = "2026-10-10T11:00:00+04:00";
    const opened = await desk.ingest({ phone: "+971551120097", text: "I want a viewing", channel: "simulator", profileName: "Noura" });
    const id = String(opened?.id);
    const current = await desk.getConversation(id);
    await db.conversation.update({
      where: { id },
      data: {
        assignedAgentId: "agent_layla",
        state: {
          ...current.state,
          humanHeld: true,
          agentId: "agent_layla",
          agentName: "Layla Hassan",
          offeredListingRefs: ["JVC-S-2-01"],
          viewing: { slotId: "slot:20261010T1100", labelEn: "ignored", labelAr: "ignored", status: "confirmed", startsAt },
        },
      },
    });
    const sent = await desk.sendScheduledViewingReminder(id, startsAt, new Date("2026-10-08T06:00:00Z"));
    expect(sent.status).toBe("sent");
    expect(sent.body).toContain("Layla Hassan");
    expect(sent.body).toContain("Saturday 10 October at 11:00");
    const held = await desk.getConversation(id);
    expect(held.state.humanHeld).toBe(true);
  });

  it("does not schedule or scan a viewing reminder in demo mode", async () => {
    delete process.env.GEMINI_API_KEY;
    const previous = process.env.PRODUCT_MODE;
    delete process.env.PRODUCT_MODE;
    try {
      const db = flowDb();
      const desk = deskOf(db, new GeminiService());
      const scheduled: string[] = [];
      desk.setViewingReminderScheduler(async () => {
        scheduled.push("scheduled");
      });
      const opened = await desk.ingest({ phone: "+971551120098", text: "hello", channel: "simulator" });
      const id = String(opened?.id);
      const startsAt = "2026-10-12T11:00:00+04:00";
      const current = await desk.getConversation(id);
      await db.conversation.update({
        where: { id },
        data: {
          viewingConfirmedAt: new Date("2026-10-05T06:00:00Z"),
          state: {
            ...current.state,
            viewing: { slotId: "slot:20261012T1100", labelEn: "Monday", labelAr: "الاثنين", status: "pending", startsAt },
          },
        },
      });
      await desk.agentAction(id, "confirm");
      expect(scheduled).toEqual([]);
      desk.runSlaCheck = async () => ({ alerts: 0 });
      desk.runTokenHealth = async () => ({ checked: false });
      await desk.runSchedulerTick(new Date("2026-10-11T06:00:00Z"));
      const stored = await db.conversation.findUnique({ where: { id } });
      expect(stored?.viewingReminderFor ?? null).toBeNull();
      expect(scheduled).toEqual([]);
    } finally {
      if (previous === undefined) delete process.env.PRODUCT_MODE;
      else process.env.PRODUCT_MODE = previous;
    }
  });
});

function usage(lane: "reply" | "extract", outcome: string) {
  return {
    lane,
    outcome,
    model: "gemini-test",
    inputTokens: 1,
    outputTokens: 1,
    audioSeconds: 0,
    usd: 0,
  };
}
