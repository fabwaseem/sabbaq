import { createHmac } from "crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_BUSINESS_HOURS, DEMO_SLOT_RULES, emptyState } from "@sabbaq/core";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import {
  InboundEmailService,
  PrismaInboundStore,
  inboundSignatureOk,
  signInboundBody,
  verifySabbaqSignature,
  verifySvixSignature,
} from "../src/modules/mail/inbound-email";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { permissionFor } from "../src/modules/auth/product-auth";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const previous = {
  mode: process.env.PRODUCT_MODE,
  enabled: process.env.INBOUND_EMAIL_ENABLED,
};

afterEach(() => {
  restore("PRODUCT_MODE", previous.mode);
  restore("INBOUND_EMAIL_ENABLED", previous.enabled);
});

describe("inbound email signature", () => {
  it("accepts the worker HMAC and rejects a different secret", () => {
    const body = Buffer.from("raw-mime");
    const secret = "desk-secret";
    const signature = signInboundBody(secret, body);
    expect(verifySabbaqSignature(body, signature, secret)).toBe(true);
    expect(verifySabbaqSignature(body, `sha256=${signature}`, secret)).toBe(true);
    expect(verifySabbaqSignature(body, signature, "other-secret")).toBe(false);
    expect(verifySabbaqSignature(body, "not-hex", secret)).toBe(false);
    expect(inboundSignatureOk(body, { sabbaq: signature, svixSignature: "v1,bad" }, secret)).toBe(true);
  });

  it("accepts a fresh Svix signature and rejects a skewed timestamp", () => {
    const body = Buffer.from('{"data":{}}');
    const rawKey = Buffer.from("supersecretkey");
    const secret = `whsec_${rawKey.toString("base64")}`;
    const id = "msg_1";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const mac = createHmac("sha256", rawKey).update(`${id}.${timestamp}.${body.toString("utf8")}`).digest("base64");
    expect(verifySvixSignature(body, { id, timestamp, signature: `v1,${mac}` }, secret)).toBe(true);
    const stale = String(Number(timestamp) - 600);
    const staleMac = createHmac("sha256", rawKey).update(`${id}.${stale}.${body.toString("utf8")}`).digest("base64");
    expect(verifySvixSignature(body, { id, timestamp: stale, signature: `v1,${staleMac}` }, secret)).toBe(false);
  });

  it("keeps the webhook public and the rotate route on settings", () => {
    expect(permissionFor("POST", "/v1/webhooks/inbound-email")).toBe("public");
    expect(permissionFor("GET", "/v1/webhooks/inbound-email")).toBe("deny");
    expect(permissionFor("GET", "/v1/inbound-email")).toBe("inbox");
    expect(permissionFor("POST", "/v1/inbound-email/rotate")).toBe("settings");
  });
});

describe("inbound email inbox", () => {
  it("stays dark in demo mode", async () => {
    delete process.env.PRODUCT_MODE;
    process.env.INBOUND_EMAIL_ENABLED = "true";
    const service = new InboundEmailService({} as PrismaService);
    await expect(service.accept(Buffer.from("hello"), "text/plain")).resolves.toEqual({ status: 404 });
  });

  it("dedupes on Message-ID and ignores a workspace id in the body", async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.INBOUND_EMAIL_ENABLED = "true";
    const inserted: Array<{ workspaceId: string | null; messageId: string }> = [];
    const prisma = {
      workspace: {
        findFirst: async ({ where }: { where: { slug: string; inboundEmailToken: string } }) =>
          where.slug === "gulf-homes" && where.inboundEmailToken === "abc123def456"
            ? { id: "ws-a", portalEmailEnabled: true }
            : null,
      },
      inboundEmail: {
        create: async ({ data }: { data: { workspaceId: string | null; messageId: string } }) => {
          if (inserted.some((row) => row.messageId === data.messageId)) {
            const error = new Error("unique") as Error & { code: string };
            error.code = "P2002";
            throw error;
          }
          inserted.push({ workspaceId: data.workspaceId, messageId: data.messageId });
          return { id: "mail-1", ...data };
        },
        update: async () => ({}),
      },
    };
    const service = new InboundEmailService(prisma as unknown as PrismaService);
    const body = Buffer.from(
      JSON.stringify({
        workspaceId: "another-tenant",
        data: {
          message_id: "synthetic-1@propertyfinder.ae",
          from: "leads@propertyfinder.ae",
          to: ["leads+gulf-homes-abc123def456@in.getsabbaq.com"],
          subject: "New lead",
          text: "Name: Sarah Ahmed\nPhone: +971501234567",
        },
      }),
    );
    await expect(service.accept(body, "application/json")).resolves.toEqual({ status: 200 });
    await expect(service.accept(body, "application/json")).resolves.toEqual({ status: 200 });
    expect(inserted).toEqual([{ workspaceId: "ws-a", messageId: "synthetic-1@propertyfinder.ae" }]);
  });

  it("asks the desk to wait when the receipt is inside Dubai quiet hours", async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.INBOUND_EMAIL_ENABLED = "true";
    const seen: Array<{ deferSend: boolean }> = [];
    const row = {
      id: "mail-1",
      workspaceId: "ws-a",
      messageId: "m1",
      fromAddress: "leads@propertyfinder.ae",
      subject: "New lead",
      textBody: "Name: Sarah Ahmed\nPhone: +971501234567",
      status: "pending",
      receivedAt: new Date("2026-10-10T17:30:00.000Z"),
      nextAttemptAt: new Date("2026-10-10T17:00:00.000Z"),
      attempts: 0,
      parseStatus: "pending",
    };
    const prisma = {
      workspace: {
        findUnique: async () => ({ portalEmailEnabled: true }),
      },
      inboundEmail: {
        updateMany: async ({ where }: { where: { id: string; status: string } }) => {
          if (where.id === row.id && row.status === "pending" && where.status === "pending") {
            row.status = "processing";
            row.attempts += 1;
            return { count: 1 };
          }
          return { count: 0 };
        },
        findUnique: async () => row,
        update: async ({ data }: { data: { status?: string; nextAttemptAt?: Date } }) => {
          Object.assign(row, data);
          return row;
        },
      },
    };
    const desk = {
      acceptPortalLead: async (input: { deferSend: boolean }) => {
        seen.push({ deferSend: input.deferSend });
        return {
          conversationId: "c1",
          status: "deferred",
          retryAt: input.deferSend ? new Date("2026-10-11T04:00:00.000Z") : null,
        };
      },
    };
    const service = new InboundEmailService(prisma as unknown as PrismaService, desk as unknown as DeskService);
    const outcome = await service.process("mail-1", new Date("2026-10-10T17:30:00.000Z"));
    expect(seen).toEqual([{ deferSend: true }]);
    expect(outcome.retryAt?.toISOString()).toBe("2026-10-11T04:00:00.000Z");
    expect(row.status).toBe("pending");
    expect(row.nextAttemptAt?.toISOString()).toBe("2026-10-11T04:00:00.000Z");
  });
});

describe("portal lead first contact", () => {
  it("stores a shadow draft and does not call WhatsApp", async () => {
    process.env.PRODUCT_MODE = "1";
    const { db, messages, consents, conversations } = memoryDesk({ shadowMode: true });
    const whatsapp = { sendTemplate: vi.fn(), sendOutbound: vi.fn() };
    const desk = new DeskService(
      db as unknown as PrismaService,
      whatsapp as unknown as WhatsAppService,
      new GeminiService(),
      {} as OnboardingService,
    );
    const first = await desk.acceptPortalLead(lead("+971501234567"));
    const second = await desk.acceptPortalLead({ ...lead("+971501234567"), inboundEmailId: "mail-2" });
    expect(first.status).toBe("draft");
    expect(second.status).toBe("attached");
    const drafts = messages.filter((row) => row.direction === "out" && row.status === "draft");
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.body).toContain("enquiry about");
    expect(drafts[0]?.meta).toMatchObject({ portalIntro: true });
    expect(conversations[0]?.firstReplyAt).toBeNull();
    expect(conversations[0]?.lastInboundAt).toBeNull();
    expect(conversations[0]?.firstInboundAt).toBeNull();
    expect(consents.length).toBeGreaterThan(0);
    expect(consents.every((row) => row.source === "portal_email" && row.action === "granted")).toBe(true);
    expect(whatsapp.sendTemplate).not.toHaveBeenCalled();
    expect(whatsapp.sendOutbound).not.toHaveBeenCalled();
    expect(messages.some((row) => row.kind === "email")).toBe(true);
  });

  it("does not send or grant consent after STOP", async () => {
    process.env.PRODUCT_MODE = "1";
    const { db, messages, consents, conversations } = memoryDesk({
      shadowMode: false,
      seed: {
        id: "c-stop",
        leadPhone: "+971501111111",
        state: { ...emptyState(), optedOut: true },
        lastInboundAt: null,
        firstInboundAt: new Date("2026-10-01T08:00:00.000Z"),
      },
    });
    const whatsapp = { sendTemplate: vi.fn(), sendOutbound: vi.fn() };
    const desk = new DeskService(
      db as unknown as PrismaService,
      whatsapp as unknown as WhatsAppService,
      new GeminiService(),
      {} as OnboardingService,
    );
    const result = await desk.acceptPortalLead(lead("+971501111111"));
    expect(result.status).toBe("opted_out");
    expect(messages.filter((row) => row.direction === "out")).toHaveLength(0);
    expect(consents).toHaveLength(0);
    expect(conversations[0]?.sourceReceivedAt).toBeNull();
    expect(whatsapp.sendTemplate).not.toHaveBeenCalled();
  });

  it("attaches a portal email to the existing WhatsApp conversation for that phone", async () => {
    process.env.PRODUCT_MODE = "1";
    const { db, messages, conversations } = memoryDesk({
      shadowMode: true,
      seed: {
        id: "c-wa",
        leadPhone: "+971501234567",
        state: emptyState(),
        lastInboundAt: new Date("2026-10-09T10:00:00.000Z"),
        firstInboundAt: new Date("2026-10-09T10:00:00.000Z"),
      },
    });
    const desk = new DeskService(
      db as unknown as PrismaService,
      { sendTemplate: vi.fn(), sendOutbound: vi.fn() } as unknown as WhatsAppService,
      new GeminiService(),
      {} as OnboardingService,
    );
    const result = await desk.acceptPortalLead(lead("+971501234567"));
    expect(result.status).toBe("attached");
    expect(result.conversationId).toBe("c-wa");
    expect(conversations).toHaveLength(1);
    expect(conversations[0]?.source).toBe("property_finder");
    expect(conversations[0]?.sourceReceivedAt).toBeNull();
    expect(messages.filter((row) => row.direction === "out")).toHaveLength(0);
    expect(messages.some((row) => row.kind === "email")).toBe(true);
  });
});

describe("inbound store dedupe", () => {
  it("returns duplicate when Message-ID is already stored", async () => {
    const prisma = {
      inboundEmail: {
        create: async () => {
          const error = new Error("unique") as Error & { code: string };
          error.code = "P2002";
          throw error;
        },
      },
    };
    const store = new PrismaInboundStore(prisma as unknown as PrismaService);
    await expect(
      store.insert({
        workspaceId: "ws-a",
        messageId: "same",
        toAddress: "leads+gulf-homes-abc123def456@in.getsabbaq.com",
        fromAddress: "leads@propertyfinder.ae",
        subject: "New lead",
        textBody: "Phone: +971501234567",
        rawBytes: 20,
        strippedAttachments: 1,
        receivedAt: new Date(),
      }),
    ).resolves.toEqual({ id: "", duplicate: true });
  });
});

function restore(name: "PRODUCT_MODE" | "INBOUND_EMAIL_ENABLED", value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function lead(phone: string) {
  return {
    portal: "property_finder" as const,
    confidence: "high" as const,
    name: "Sarah Ahmed",
    phone,
    email: "sarah.ahmed@example.com",
    message: "Is this still available?",
    listingRef: "AP123456",
    listingUrl: "https://www.propertyfinder.ae/en/plp/example",
    propertyType: "Apartment",
    location: "Dubai Marina",
    priceAed: 1850000,
    bedrooms: 2,
    leadType: "whatsapp" as const,
    workspaceId: "ws",
    receivedAt: new Date("2026-10-10T10:00:00.000Z"),
    inboundEmailId: "mail-1",
    deferSend: false,
  };
}

function memoryDesk(options: {
  shadowMode: boolean;
  seed?: {
    id: string;
    leadPhone: string;
    state: unknown;
    lastInboundAt: Date | null;
    firstInboundAt: Date | null;
  };
}) {
  const conversations: Array<Record<string, unknown>> = [];
  const messages: Array<Record<string, unknown>> = [];
  const consents: Array<Record<string, unknown>> = [];
  if (options.seed) {
    conversations.push({
      workspaceId: "ws",
      channel: "whatsapp",
      language: "en",
      status: "new",
      source: null,
      sourceReceivedAt: null,
      listingRef: null,
      listingLabel: null,
      leadName: null,
      firstReplyAt: null,
      ...options.seed,
    });
  }
  const workspace = {
    id: "ws",
    slug: "gulf-homes",
    name: "Gulf",
    brandName: "Gulf Homes",
    languages: ["en", "ar"],
    timezone: "Asia/Dubai",
    businessHours: DEMO_BUSINESS_HOURS,
    slotRules: DEMO_SLOT_RULES,
    slaMinutes: 10,
    shadowMode: options.shadowMode,
    shadowForced: false,
    managerName: "M",
    managerPhone: "+971500000099",
    approverName: null,
    approverPhone: null,
    rrCursor: 0,
    areas: [{ name: "Dubai Marina" }],
    fixedDemoSlots: false,
    simulatorEnabled: false,
    webhookOverride: false,
    portalEmailEnabled: true,
    inboundEmailToken: "abc123def456",
  };
  const db = {
    workspace: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) =>
        where.id === "ws" || where.slug === "gulf-homes" ? workspace : null,
      update: async () => workspace,
      updateMany: async () => ({ count: 1 }),
    },
    conversation: {
      findUnique: async ({ where }: { where: { id?: string; workspaceId_leadPhone?: { leadPhone: string } } }) => {
        if (where.workspaceId_leadPhone) {
          return conversations.find((row) => row.leadPhone === where.workspaceId_leadPhone?.leadPhone) ?? null;
        }
        if (where.id) return conversations.find((row) => row.id === where.id) ?? null;
        return null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: "c-new",
          language: "en",
          lastInboundAt: null,
          firstInboundAt: null,
          firstReplyAt: null,
          ...data,
        };
        conversations.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = conversations.find((item) => item.id === where.id);
        if (!row) throw new Error("missing conversation");
        Object.assign(row, data);
        return row;
      },
    },
    message: {
      findMany: async ({ where }: { where?: { kind?: string; direction?: string } }) =>
        messages.filter((row) => {
          if (where?.kind && row.kind !== where.kind) return false;
          if (where?.direction && row.direction !== where.direction) return false;
          return true;
        }),
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `m${messages.length + 1}`, ...data };
        messages.push(row);
        return row;
      },
    },
    consentEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        consents.push(data);
        return data;
      },
    },
    listing: { findMany: async () => [] },
  };
  return { db, conversations, messages, consents };
}
