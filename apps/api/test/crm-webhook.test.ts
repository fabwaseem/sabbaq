import { BadRequestException, NotFoundException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { crmPayload, type CrmLeadData } from "@sabbaq/core";
import { signCrmBody } from "../src/modules/whatsapp/crm-webhook";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { setHostLookupForTests } from "../src/modules/common/safe-url";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";
import type { ResolvedWorkspace } from "../src/modules/workspace/tenancy";

const previousMode = process.env.PRODUCT_MODE;
const previousKey = process.env.DATA_ENCRYPTION_KEY;
const previousV2 = process.env.ENCRYPTION_KEY_V2;
const previousSalt = process.env.ENCRYPTION_SALT_V2;
const SECRET = "crm-secret";

afterEach(() => {
  restore("PRODUCT_MODE", previousMode);
  restore("DATA_ENCRYPTION_KEY", previousKey);
  restore("ENCRYPTION_KEY_V2", previousV2);
  restore("ENCRYPTION_SALT_V2", previousSalt);
  setHostLookupForTests(null);
});

describe("CRM webhook", () => {
  it("rejects a private URL, signs the body, and retries a failed post", async () => {
    process.env.PRODUCT_MODE = "1";
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    delete process.env.ENCRYPTION_KEY_V2;
    delete process.env.ENCRYPTION_SALT_V2;
    setHostLookupForTests(async (hostname) => (hostname === "evil.test" ? ["10.0.0.1"] : ["203.0.113.10"]));
    const harness = crmHarness();
    const desk = harness.desk;
    await expect(desk.updateSettings({ crmWebhookUrl: "http://example.test/hook" }, "ws-1")).rejects.toBeInstanceOf(BadRequestException);
    await expect(desk.updateSettings({ crmWebhookUrl: "https://127.0.0.1/hook" }, "ws-1")).rejects.toThrow("not allowed");
    await expect(desk.updateSettings({ crmWebhookUrl: "https://evil.test/hook" }, "ws-1")).rejects.toThrow("not allowed");
    await desk.updateSettings({ crmWebhookUrl: "https://example.test/hook", crmWebhookSecret: SECRET }, "ws-1");
    const settings = await desk.getSettings("ws-1");
    expect(settings.crmWebhookSecretSet).toBe(true);
    expect(JSON.stringify(settings)).not.toContain(SECRET);
    const calls: Array<{ headers: Record<string, string>; body: string }> = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
      calls.push({ headers: (init?.headers ?? {}) as Record<string, string>, body: String(init?.body ?? "") });
      return new Response("no", { status: 500 });
    }) as typeof fetch;
    try {
      const sent = await desk.sendCrmTest("ws-1");
      expect(sent.event).toBe("webhook.test");
      expect(harness.enqueued).toEqual([sent.id]);
      const stored = harness.deliveries[0];
      expect(stored?.body).not.toContain(SECRET);
      expect(stored?.body).toContain("webhook.test");
      await expect(desk.deliverCrmWebhook(sent.id, { attempt: 1, final: false })).rejects.toThrow("crm delivery failed");
      expect(harness.deliveries[0]?.status).toBe("pending");
      expect(harness.deliveries[0]?.attempts).toBe(1);
      expect(harness.deliveries[0]?.lastStatus).toBe(500);
      const signature = calls[0]?.headers["x-sabbaq-signature"];
      expect(signature).toBe(`sha256=${signCrmBody(calls[0]?.body ?? "", SECRET)}`);
      await desk.deliverCrmWebhook(sent.id, { attempt: 6, final: true });
      expect(harness.deliveries[0]?.status).toBe("failed");
    } finally {
      globalThis.fetch = original;
    }
  });

  it("does not store an event outside product mode, and a blocked address fails without a retry", async () => {
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    delete process.env.ENCRYPTION_KEY_V2;
    delete process.env.ENCRYPTION_SALT_V2;
    delete process.env.PRODUCT_MODE;
    const harness = crmHarness();
    await harness.desk.recordCrmEvents({
      settings: { id: "ws-1", legacy: false, crmWebhookUrl: "https://example.test/hook", crmWebhookSecretSet: true } as ResolvedWorkspace,
      events: ["lead.created"],
      data: leadData(),
    });
    expect(harness.deliveries).toHaveLength(0);
    process.env.PRODUCT_MODE = "1";
    setHostLookupForTests(async () => ["203.0.113.10"]);
    harness.row.crmWebhookUrl = "https://example.test/hook";
    harness.row.crmWebhookSecretEnc = new (await import("../src/modules/crypto/crypto.service")).CryptoService().encrypt(SECRET);
    await harness.desk.recordCrmEvents({
      settings: { id: "ws-1", legacy: false, crmWebhookUrl: harness.row.crmWebhookUrl, crmWebhookSecretSet: true } as ResolvedWorkspace,
      events: ["lead.created"],
      data: leadData(),
    });
    expect(harness.deliveries).toHaveLength(1);
    expect(crmPayload(JSON.parse(String(harness.deliveries[0]?.body))).length).toBeGreaterThan(10);
    harness.row.crmWebhookUrl = "https://evil.test/hook";
    setHostLookupForTests(async () => ["10.0.0.1"]);
    const id = String(harness.deliveries[0]?.id);
    await harness.desk.deliverCrmWebhook(id, { attempt: 1, final: false });
    expect(harness.deliveries[0]?.status).toBe("failed");
    expect(harness.deliveries[0]?.lastError).toBe("blocked");
    await harness.desk.resendCrmDelivery("ws-1", id);
    expect(harness.deliveries[0]?.status).toBe("pending");
    expect(harness.enqueued.filter((item) => item === id).length).toBeGreaterThan(1);
    await expect(harness.desk.resendCrmDelivery("ws-1", "missing")).rejects.toBeInstanceOf(NotFoundException);
  });
});

function restore(name: "PRODUCT_MODE" | "DATA_ENCRYPTION_KEY" | "ENCRYPTION_KEY_V2" | "ENCRYPTION_SALT_V2", value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function leadData(): CrmLeadData {
  return {
    conversationId: "conv-1",
    phone: "+971500000000",
    name: "Noura",
    channel: "whatsapp",
    source: null,
    status: "new",
    language: "en",
    agent: null,
    handedOff: false,
    viewingBooked: false,
    viewingTime: null,
  };
}

function crmHarness() {
  const row: Record<string, unknown> = {
    id: "ws-1",
    slug: "palm",
    name: "Palm",
    brandName: "Palm",
    languages: ["en", "ar"],
    timezone: "Asia/Dubai",
    businessHours: {},
    slotRules: {},
    slaMinutes: 15,
    shadowMode: false,
    managerName: "Ada",
    managerPhone: "+971500000000",
    rrCursor: 0,
    areas: [],
    fixedDemoSlots: false,
    simulatorEnabled: false,
    webhookOverride: false,
    crmWebhookUrl: null,
    crmWebhookSecretEnc: null,
  };
  const deliveries: Array<Record<string, unknown>> = [];
  const enqueued: string[] = [];
  const prisma = {
    workspace: {
      findUnique: async () => row,
      update: async ({ data }: { data: Record<string, unknown> }) => {
        for (const [key, value] of Object.entries(data)) {
          if (value !== undefined) row[key] = value;
        }
        return row;
      },
    },
    crmDelivery: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        deliveries.push({ ...data, attempts: 0, lastStatus: null, lastError: null, createdAt: new Date(), deliveredAt: null });
        return data;
      },
      findMany: async () => deliveries,
      findUnique: async ({ where }: { where: { id: string } }) => deliveries.find((item) => item.id === where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const found = deliveries.find((item) => item.id === where.id);
        if (found) Object.assign(found, data);
        return found;
      },
    },
  };
  const desk = new DeskService(
    prisma as unknown as PrismaService,
    {} as WhatsAppService,
    new GeminiService(),
    {} as OnboardingService,
  );
  desk.setCrmEnqueue(async (id) => {
    enqueued.push(id);
  });
  return { desk, row, deliveries, enqueued };
}
