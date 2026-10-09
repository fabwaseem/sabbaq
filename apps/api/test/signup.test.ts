import { BadRequestException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { CryptoService } from "../src/crypto.service";
import { DeskController } from "../src/desk.controller";
import type { DeskService } from "../src/desk.service";
import { OnboardingService } from "../src/onboarding";
import type { PrismaService } from "../src/prisma.service";
import { WhatsAppService } from "../src/whatsapp";

const originalFetch = globalThis.fetch;
const envKeys = ["META_APP_ID", "META_ES_CONFIG_ID", "WHATSAPP_APP_SECRET", "DATA_ENCRYPTION_KEY", "PUBLIC_WEBHOOK_BASE_URL", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_GRAPH_VERSION"] as const;
const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const key of envKeys) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
});

describe("embedded signup", () => {
  it("subscribes before the callback override and refuses a number owned by another workspace", async () => {
    process.env.META_APP_ID = "app-id";
    process.env.META_ES_CONFIG_ID = "config-id";
    process.env.WHATSAPP_APP_SECRET = "unit-app-secret";
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    process.env.PUBLIC_WEBHOOK_BASE_URL = "https://example.com";
    process.env.WHATSAPP_VERIFY_TOKEN = "unit-verify";
    process.env.WHATSAPP_GRAPH_VERSION = "v21.0";

    const db = signupDb();
    db.connections.push({
      id: "conn-other",
      workspaceId: "other",
      settingsId: null,
      phoneNumberId: "pn-taken",
      wabaId: "waba-taken",
      accessTokenEnc: "enc",
      pinEnc: null,
    });
    const calls: Array<{ url: string; method: string; body: string }> = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const body = typeof init?.body === "string" ? init.body : "";
      calls.push({ url, method: init?.method ?? "GET", body });
      if (url.includes("debug_token")) return json({ data: { is_valid: true, expires_at: 0, scopes: ["whatsapp_business_messaging"] } });
      if (url.includes("oauth/access_token")) return json({ access_token: "exchanged-not-real" });
      if (url.includes("pn-1?")) return json({ display_phone_number: "+971 50 000 0000", verified_name: "Desk" });
      if (url.includes("message_templates") && init?.method === "POST") return json({ status: "PENDING" });
      if (url.includes("message_templates")) {
        return json({ data: [{ name: "lead_assigned_v1", language: "en", status: "APPROVED", category: "UTILITY" }] });
      }
      return json({ success: true });
    };
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());

    await expect(
      onboarding.complete({ code: "unit-code", phoneNumberId: "pn-taken", wabaId: "waba-new" }, "demo"),
    ).rejects.toThrow(/another workspace/);
    expect(calls).toHaveLength(0);

    await onboarding.complete({ code: "unit-code", phoneNumberId: "pn-1", wabaId: "waba-1" }, "demo");
    const paths = calls.map((call) => `${call.method} ${call.url.split("?")[0]}`);
    expect(paths).toEqual([
      "GET https://graph.facebook.com/v21.0/oauth/access_token",
      "GET https://graph.facebook.com/v21.0/pn-1",
      "POST https://graph.facebook.com/v21.0/waba-1/subscribed_apps",
      "POST https://graph.facebook.com/v21.0/waba-1/subscribed_apps",
      "POST https://graph.facebook.com/v21.0/pn-1/register",
      "GET https://graph.facebook.com/v21.0/debug_token",
    ]);
    expect(calls[2].body).toContain("smb_message_echoes");
    expect(calls[3].body).toContain("https://example.com/v1/webhooks/whatsapp/demo");
    expect(calls[3].body).not.toContain("unit-app-secret");
    const saved = db.connections.find((row) => row.workspaceId === "demo" && row.phoneNumberId === "pn-1");
    expect(saved?.tokenExpiresAt).toBeNull();
    expect(saved?.tokenIsValid).toBe(true);
    expect(String(saved?.tokenScopes)).not.toContain("unit-app-secret");

    calls.length = 0;
    await onboarding.submitDefaultTemplates("demo");
    const submitted = calls.filter((call) => call.url.includes("message_templates") && call.method === "POST");
    expect(submitted).toHaveLength(16);
    expect(submitted.some((call) => call.body.includes("body_text") && call.body.includes("lead_assigned_v2"))).toBe(true);
    expect(db.templates).toHaveLength(16);
    await onboarding.syncTemplates("demo");
    expect(await onboarding.approvedTemplate("demo", "lead_assigned_v1", "en")).toBe(true);
  });

  it("records a rejected template and still submits the rest", async () => {
    process.env.META_APP_ID = "app-id";
    process.env.META_ES_CONFIG_ID = "config-id";
    process.env.WHATSAPP_APP_SECRET = "unit-app-secret";
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    process.env.PUBLIC_WEBHOOK_BASE_URL = "https://example.com";
    process.env.WHATSAPP_VERIFY_TOKEN = "unit-verify";
    process.env.WHATSAPP_GRAPH_VERSION = "v21.0";

    const db = signupDb();
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("debug_token")) return json({ data: { is_valid: true, expires_at: 0, scopes: ["whatsapp_business_messaging"] } });
      if (url.includes("oauth/access_token")) return json({ access_token: "exchanged-not-real" });
      if (url.includes("pn-1?")) return json({ display_phone_number: "+971 50 000 0000", verified_name: "Desk" });
      return json({ success: true });
    };
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());
    await onboarding.complete({ code: "unit-code", phoneNumberId: "pn-1", wabaId: "waba-1" }, "demo");

    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const body = typeof init?.body === "string" ? init.body : "";
      if (url.includes("message_templates") && init?.method === "POST" && body.includes('"name":"lead_assigned_v2"') && body.includes('"language":"en"')) {
        return new Response(JSON.stringify({ error: { code: 2388299, message: "variables cannot start the body" } }), {
          status: 400,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("message_templates") && init?.method === "POST") return json({ status: "PENDING" });
      return json({ success: true });
    };

    const saved = await onboarding.submitDefaultTemplates("demo");
    expect(saved).toHaveLength(16);
    const rejected = saved.find((row) => row.name === "lead_assigned_v2" && row.language === "en");
    expect(rejected?.status).toBe("ERROR");
    expect(rejected?.error).toMatch(/variables cannot start the body/);
    const others = saved.filter((row) => !(row.name === "lead_assigned_v2" && row.language === "en"));
    expect(others).toHaveLength(15);
    expect(others.every((row) => row.status === "PENDING" && !row.error)).toBe(true);
  });

  it("answers a per-workspace verify challenge and saves the connection when the override fails", async () => {
    process.env.META_APP_ID = "app-id";
    process.env.META_ES_CONFIG_ID = "config-id";
    process.env.WHATSAPP_APP_SECRET = "unit-app-secret";
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    process.env.PUBLIC_WEBHOOK_BASE_URL = "https://example.com";
    process.env.WHATSAPP_VERIFY_TOKEN = "unit-verify";
    process.env.WHATSAPP_GRAPH_VERSION = "v21.0";
    const sent: { status?: number; body?: string } = {};
    const res = {
      status(code: number) {
        sent.status = code;
        return this;
      },
      send(body: string) {
        sent.body = body;
      },
    };
    const controller = new DeskController({} as DeskService, new WhatsAppService());
    controller.verifyWebhookForWorkspace("subscribe", "unit-verify", "challenge-1", res as never);
    expect(sent).toEqual({ status: 200, body: "challenge-1" });

    const db = signupDb();
    let overrides = 0;
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("debug_token")) return json({ data: { is_valid: true, expires_at: 0, scopes: [] } });
      if (url.includes("oauth/access_token")) return json({ access_token: "exchanged-not-real" });
      if (url.includes("pn-1?")) return json({ display_phone_number: "+971 50 000 0000", verified_name: "Desk" });
      if (url.includes("subscribed_apps")) {
        overrides += 1;
        if (overrides > 1) return new Response("no", { status: 400 });
      }
      return json({ success: true });
    };
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());
    const status = await onboarding.complete({ code: "unit-code", phoneNumberId: "pn-1", wabaId: "waba-1" }, "demo");
    expect(status.connected).toBe(true);
    expect(db.connections.some((row) => row.workspaceId === "demo")).toBe(true);
  });

  it("keeps a stored token expiry when debug_token fails", async () => {
    process.env.META_APP_ID = "app-id";
    process.env.META_ES_CONFIG_ID = "config-id";
    process.env.WHATSAPP_APP_SECRET = "unit-app-secret";
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    process.env.WHATSAPP_GRAPH_VERSION = "v21.0";
    const db = signupDb();
    const stored = new Date("2027-01-01T00:00:00Z");
    db.connections.push({
      id: "conn-demo",
      workspaceId: "demo",
      accessTokenEnc: new CryptoService().encrypt("stored-token"),
      systemUserTokenEnc: null,
      tokenExpiresAt: stored,
      tokenInvalid: false,
      tokenIsValid: true,
    });
    globalThis.fetch = async () => new Response("no", { status: 500 });
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());
    await onboarding.refreshAllTokens();
    expect(db.connections[0]?.tokenExpiresAt).toEqual(stored);

    db.connections[0].tokenExpiresAt = null;
    await onboarding.refreshAllTokens();
    const fallback = db.connections[0]?.tokenExpiresAt as Date;
    expect(fallback.getTime()).toBeGreaterThan(Date.now() + 50 * 24 * 60 * 60 * 1000);
  });

  it("rejects a system-user token debug_token calls invalid", async () => {
    process.env.META_APP_ID = "app-id";
    process.env.META_ES_CONFIG_ID = "config-id";
    process.env.WHATSAPP_APP_SECRET = "unit-app-secret";
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    process.env.WHATSAPP_GRAPH_VERSION = "v21.0";
    const db = signupDb();
    db.connections.push({
      id: "conn-demo",
      workspaceId: "demo",
      accessTokenEnc: "enc",
      systemUserTokenLast4: null,
    });
    globalThis.fetch = async () => json({ data: { is_valid: false, expires_at: 0, scopes: [] } });
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());
    await expect(onboarding.setSystemUserToken("demo", "unit-token-value")).rejects.toBeInstanceOf(BadRequestException);
    expect(db.connections[0]?.systemUserTokenLast4).toBeNull();

    globalThis.fetch = async () => json({ data: { is_valid: true, expires_at: 0, scopes: ["whatsapp_business_messaging"] } });
    const saved = await onboarding.setSystemUserToken("demo", "unit-token-value");
    expect(saved).toEqual({ systemUserTokenLast4: "alue" });
    expect(JSON.stringify(saved)).not.toContain("unit-token-value");
  });
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

function signupDb() {
  const connections: Array<Record<string, unknown>> = [];
  const templates: Array<Record<string, unknown>> = [];
  const workspaces = [
    { id: "demo", slug: "demo", webhookOverride: true },
    { id: "other", slug: "other", webhookOverride: false },
  ];
  function findConnection(where: { id?: string; phoneNumberId?: string; wabaId?: string; workspaceId?: string; settingsId?: number }) {
    return (
      connections.find((row) => {
        if (where.id) return row.id === where.id;
        if (where.phoneNumberId) return row.phoneNumberId === where.phoneNumberId;
        if (where.wabaId) return row.wabaId === where.wabaId;
        if (where.workspaceId) return row.workspaceId === where.workspaceId;
        if (where.settingsId != null) return row.settingsId === where.settingsId;
        return false;
      }) ?? null
    );
  }
  return {
    connections,
    templates,
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => workspaces.find((row) => row.id === where.id) ?? null,
    },
    whatsAppConnection: {
      findMany: async () => connections,
      findUnique: async ({ where }: { where: { id?: string; phoneNumberId?: string; wabaId?: string; workspaceId?: string; settingsId?: number } }) =>
        findConnection(where),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: "conn-new", tokenExpiresAt: null, connectedAt: new Date(), historyNote: null, businessId: null, displayNumber: null, verifiedName: null, source: "embedded_signup", ...data };
        connections.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = findConnection(where);
        if (!row) throw new Error("missing");
        Object.assign(row, data);
        return row;
      },
    },
    whatsAppTemplate: {
      findMany: async ({ where }: { where?: { workspaceId?: string } } = {}) =>
        templates.filter((row) => !where?.workspaceId || row.workspaceId === where.workspaceId),
      findUnique: async ({ where }: { where: { workspaceId_name_language: { workspaceId: string; name: string; language: string } } }) => {
        const key = where.workspaceId_name_language;
        return templates.find((row) => row.workspaceId === key.workspaceId && row.name === key.name && row.language === key.language) ?? null;
      },
      upsert: async ({
        where,
        update,
        create,
      }: {
        where: { workspaceId_name_language: { workspaceId: string; name: string; language: string } };
        update: Record<string, unknown>;
        create: Record<string, unknown>;
      }) => {
        const key = where.workspaceId_name_language;
        const existing = templates.find((row) => row.workspaceId === key.workspaceId && row.name === key.name && row.language === key.language);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row = { id: `tpl-${templates.length + 1}`, ...create };
        templates.push(row);
        return row;
      },
    },
  };
}
