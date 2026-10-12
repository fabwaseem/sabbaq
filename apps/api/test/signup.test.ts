import { BadRequestException, ForbiddenException, HttpException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATES } from "@sabbaq/core";
import type { AuthService } from "../src/modules/auth/auth.service";
import { CryptoService } from "../src/modules/crypto/crypto.service";
import { DeskController } from "../src/modules/desk/desk.controller";
import type { DeskService } from "../src/modules/desk/desk.service";
import { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const originalFetch = globalThis.fetch;
const envKeys = [
  "META_APP_ID",
  "META_ES_CONFIG_ID",
  "WHATSAPP_APP_SECRET",
  "DATA_ENCRYPTION_KEY",
  "PUBLIC_WEBHOOK_BASE_URL",
  "WHATSAPP_VERIFY_TOKEN",
  "WHATSAPP_GRAPH_VERSION",
  "PRODUCT_MODE",
  "ENCRYPTION_KEY_V2",
  "ENCRYPTION_SALT_V2",
] as const;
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
    const submitted = await onboarding.submitDefaultTemplates("demo");
    const posts = calls.filter((call) => call.url.includes("message_templates") && call.method === "POST");
    expect(posts).toHaveLength(DEFAULT_TEMPLATES.length);
    expect(submitted.failed).toEqual([]);
    expect(submitted.synced).toBe(true);
    expect(submitted.templates).toHaveLength(DEFAULT_TEMPLATES.length);
    expect(db.templates).toHaveLength(DEFAULT_TEMPLATES.length);
    expect(db.templates.every((row) => typeof row.status === "string" && row.status && !row.error)).toBe(true);
    const followup = posts.map((call) => JSON.parse(call.body)).find((body) => body.name === "lead_followup_v2" && body.language === "en");
    expect(followup.components[0].example.body_text[0]).toHaveLength(5);
    const assigned = posts.map((call) => JSON.parse(call.body)).find((body) => body.name === "lead_assigned_v1");
    expect(assigned.components[0]).not.toHaveProperty("example");
    expect(await onboarding.approvedTemplate("demo", "lead_assigned_v1", "en")).toBe(true);
  });

  it("lists the WABA phone when coexistence omits the phone number id", async () => {
    signupEnv();
    const db = signupDb();
    const calls: string[] = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      calls.push(`${init?.method ?? "GET"} ${url.split("?")[0]}`);
      if (url.includes("oauth/access_token")) return json({ access_token: "exchanged-not-real" });
      if (url.includes("/phone_numbers")) return json({ data: [{ id: "pn-9", display_phone_number: "+971500000009" }, { id: "pn-other" }] });
      if (url.includes("pn-9?")) return json({ display_phone_number: "+971 50 000 0009", verified_name: "Desk" });
      if (url.includes("debug_token")) return json({ data: { is_valid: true, expires_at: 0, scopes: ["whatsapp_business_messaging"] } });
      return json({ success: true });
    };
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());
    const status = await onboarding.complete({ code: "unit-code", phoneNumberId: "", wabaId: "waba-1" }, "demo");
    expect(calls.slice(0, 3)).toEqual([
      "GET https://graph.facebook.com/v21.0/oauth/access_token",
      "GET https://graph.facebook.com/v21.0/waba-1/phone_numbers",
      "GET https://graph.facebook.com/v21.0/pn-9",
    ]);
    expect(calls).toContain("POST https://graph.facebook.com/v21.0/pn-9/register");
    expect(status.phoneNumberId).toBe("pn-9");
    expect(db.connections.find((row) => row.phoneNumberId === "pn-9")?.source).toBe("embedded_signup");
  });

  it("stores a pasted system-user token encrypted without the Embedded Signup config", async () => {
    signupEnv();
    delete process.env.META_ES_CONFIG_ID;
    const db = signupDb();
    const token = "EAAmanual-token-not-real-0001";
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("debug_token")) return json({ data: { is_valid: true, expires_at: 0, scopes: ["whatsapp_business_management"] } });
      if (url.includes("pn-manual?")) return json({ display_phone_number: "+971 50 111 2222", verified_name: "Manual" });
      if (url.includes("subscribed_apps") && init?.method === "POST") return json({ success: true });
      if (url.includes("/register")) return json({ success: true });
      return json({ success: true });
    };
    const crypto = new CryptoService();
    const onboarding = new OnboardingService(db as unknown as PrismaService, crypto, new WhatsAppService());
    const status = await onboarding.connectManual({ wabaId: "waba-manual", phoneNumberId: "pn-manual", token, label: "Main" }, "demo");
    const saved = db.connections.find((row) => row.phoneNumberId === "pn-manual");
    expect(status.connected).toBe(true);
    expect(status.wabaId).toBe("waba-manual");
    expect(saved?.source).toBe("manual");
    expect(saved?.systemUserTokenLast4).toBe("0001");
    expect(crypto.decrypt(String(saved?.accessTokenEnc))).toBe(token);
    expect(crypto.decrypt(String(saved?.systemUserTokenEnc))).toBe(token);
    expect(JSON.stringify(status)).not.toContain(token);
    const rejected = await failure(() => onboarding.connectManual({ wabaId: "waba-manual", phoneNumberId: "pn-manual", token: "short" }, "demo"));
    expect(rejected.getResponse()).toMatchObject({ code: "signup_invalid" });
  });

  it("keeps submitting after one template fails, records the error, and reports it", async () => {
    signupEnv();
    const db = signupDb();
    db.connections.push({ id: "conn-demo", workspaceId: "demo", settingsId: 1, phoneNumberId: "pn-1", wabaId: "waba-1", accessTokenEnc: new CryptoService().encrypt("stored-token") });
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("message_templates") && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        if (body.name === "sla_alert_v1" && body.language === "ar") {
          return new Response(JSON.stringify({ error: { code: 100, message: "Invalid parameter EAAleaked999" } }), { status: 400 });
        }
        if (body.name === "lead_assigned_v1" && body.language === "en") {
          return new Response(JSON.stringify({ error: { code: 100, message: "Content in this language already exists" } }), { status: 400 });
        }
        return json({ status: "PENDING" });
      }
      if (url.includes("message_templates")) return json({ data: [{ name: "lead_assigned_v1", language: "en", status: "APPROVED", category: "UTILITY" }] });
      return json({ success: true });
    };
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());
    const result = await onboarding.submitDefaultTemplates("demo");
    expect(result.failed).toEqual([{ name: "sla_alert_v1", language: "ar", message: expect.stringContaining("[redacted]") }]);
    expect(JSON.stringify(result)).not.toContain("EAAleaked999");
    const rejected = result.templates.find((row) => row.name === "sla_alert_v1" && row.language === "ar");
    expect(rejected?.status).toBe("ERROR");
    expect(rejected?.error).toMatch(/\[redacted\]/);
    expect(result.templates.find((row) => row.name === "lead_assigned_v1" && row.language === "en")?.status).toBe("APPROVED");
    expect(result.templates.find((row) => row.name === "viewing_reminder_v2" && row.language === "ar")?.status).toBe("PENDING");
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
    expect(saved.templates).toHaveLength(DEFAULT_TEMPLATES.length);
    const rejected = saved.templates.find((row) => row.name === "lead_assigned_v2" && row.language === "en");
    expect(rejected?.status).toBe("ERROR");
    expect(rejected?.error).toMatch(/variables cannot start the body/);
    const others = saved.templates.filter((row) => !(row.name === "lead_assigned_v2" && row.language === "en"));
    expect(others).toHaveLength(DEFAULT_TEMPLATES.length - 1);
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

  it("refuses to connect in product mode without v2 encryption, before any Meta call", async () => {
    signupEnv();
    process.env.PRODUCT_MODE = "1";
    delete process.env.ENCRYPTION_KEY_V2;
    delete process.env.ENCRYPTION_SALT_V2;
    const db = signupDb();
    const calls = recordFetch();
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());
    const error = await failure(() => onboarding.complete({ code: "unit-code", phoneNumberId: "pn-1", wabaId: "waba-1" }, "ws-1"));
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toMatchObject({ code: "encryption_required" });
    expect(calls).toHaveLength(0);
    expect(db.connections).toHaveLength(0);
  });

  it("returns 400 number_taken for another workspace's phone id in product mode", async () => {
    signupEnv();
    process.env.PRODUCT_MODE = "1";
    v2Env();
    const db = signupDb();
    db.connections.push({ id: "conn-other", workspaceId: "other", settingsId: null, phoneNumberId: "pn-taken", wabaId: "waba-taken", accessTokenEnc: "enc", pinEnc: null });
    const calls = recordFetch();
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());
    const phone = await failure(() => onboarding.complete({ code: "unit-code", phoneNumberId: "pn-taken", wabaId: "waba-new" }, "ws-1"));
    expect(phone.getStatus()).toBe(400);
    expect(phone.getResponse()).toMatchObject({ code: "number_taken" });
    const waba = await failure(() => onboarding.complete({ code: "unit-code", phoneNumberId: "pn-new", wabaId: "waba-taken" }, "ws-1"));
    expect(waba.getResponse()).toMatchObject({ code: "waba_taken" });
    expect(calls).toHaveLength(0);
    expect(db.connections).toHaveLength(1);
  });

  it("refuses malformed ids and empty codes before any Meta call", async () => {
    signupEnv();
    const db = signupDb();
    const calls = recordFetch();
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());
    for (const input of [
      { code: "unit-code", phoneNumberId: "../pn-1", wabaId: "waba-1" },
      { code: "unit-code", phoneNumberId: "pn-1?fields=x", wabaId: "waba-1" },
      { code: " ", phoneNumberId: "pn-1", wabaId: "waba-1" },
      { code: "unit-code", phoneNumberId: "pn-1", wabaId: "" },
      { code: "unit-code", phoneNumberId: "pn-1", wabaId: "waba-1", businessId: "biz/1" },
      {} as never,
    ]) {
      const error = await failure(() => onboarding.complete(input, "demo"));
      expect(error.getResponse()).toMatchObject({ code: "signup_invalid" });
    }
    expect(calls).toHaveLength(0);
  });

  it("maps Meta failures to codes, redacts tokens, and saves nothing", async () => {
    signupEnv();
    const db = signupDb();
    const onboarding = new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());

    globalThis.fetch = async (input) =>
      String(input).includes("oauth/access_token")
        ? new Response(JSON.stringify({ error: { message: "Code expired, token EAAbadtoken123456 rejected" } }), { status: 400 })
        : json({ success: true });
    const exchange = await failure(() => onboarding.complete({ code: "unit-code", phoneNumberId: "pn-1", wabaId: "waba-1" }, "demo"));
    expect(exchange.getResponse()).toMatchObject({ code: "code_exchange_failed" });
    expect(exchange.message).toContain("[redacted]");
    expect(exchange.message).not.toContain("EAAbadtoken123456");

    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("oauth/access_token")) return json({ access_token: "exchanged-not-real" });
      if (url.includes("pn-1?")) return json({ display_phone_number: "+971 50 000 0000", verified_name: "Desk" });
      if (url.includes("/register") && init?.method === "POST") {
        return new Response(JSON.stringify({ error: { code: 133005, message: "PIN mismatch" } }), { status: 400 });
      }
      return json({ success: true });
    };
    const pin = await failure(() => onboarding.complete({ code: "unit-code", phoneNumberId: "pn-1", wabaId: "waba-1" }, "demo"));
    expect(pin.getResponse()).toMatchObject({ code: "pin_mismatch" });

    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes("oauth/access_token")) return json({ access_token: "exchanged-not-real" });
      if (url.includes("pn-1?")) return json({ display_phone_number: "+971 50 000 0000", verified_name: "Desk" });
      if (url.includes("subscribed_apps")) return new Response(JSON.stringify({ error: { message: "No permission" } }), { status: 400 });
      return json({ success: true });
    };
    const subscribe = await failure(() => onboarding.complete({ code: "unit-code", phoneNumberId: "pn-1", wabaId: "waba-1" }, "demo"));
    expect(subscribe.getResponse()).toMatchObject({ code: "subscribe_failed" });
    expect(db.connections).toHaveLength(0);
  });

  it("requires a verified email before the signup code is posted in product mode", async () => {
    process.env.PRODUCT_MODE = "1";
    let completed = 0;
    const desk = { completeSignup: async () => ((completed += 1), { connected: true }) } as unknown as DeskService;
    const accounts: Record<string, { emailVerified: boolean }> = {
      "new@example.com": { emailVerified: false },
      "owner@example.com": { emailVerified: true },
    };
    const auth = { accountFor: async (email: string) => accounts[email] ?? null } as unknown as AuthService;
    const controller = new DeskController(desk, new WhatsAppService(), auth);
    const body = { code: "unit-code", phoneNumberId: "pn-1", wabaId: "waba-1" };

    const unverified = await failure(() => controller.completeSignup(body, "ws-1", "new@example.com", "0"));
    expect(unverified).toBeInstanceOf(ForbiddenException);
    expect(unverified.getResponse()).toMatchObject({ code: "email_unverified" });
    await expect(controller.completeSignup(body, "ws-1", "", "0")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(completed).toBe(0);

    await controller.completeSignup(body, "ws-1", "owner@example.com", "0");
    await controller.completeSignup(body, "ws-1", "admin@example.com", "1");
    expect(completed).toBe(2);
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

function signupEnv() {
  process.env.META_APP_ID = "app-id";
  process.env.META_ES_CONFIG_ID = "config-id";
  process.env.WHATSAPP_APP_SECRET = "unit-app-secret";
  process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
  process.env.WHATSAPP_GRAPH_VERSION = "v21.0";
  delete process.env.PRODUCT_MODE;
  delete process.env.PUBLIC_WEBHOOK_BASE_URL;
}

function v2Env() {
  process.env.ENCRYPTION_KEY_V2 = Buffer.alloc(32, 7).toString("base64");
  process.env.ENCRYPTION_SALT_V2 = Buffer.alloc(16, 9).toString("base64");
}

function recordFetch(): string[] {
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return json({ success: true });
  };
  return calls;
}

async function failure(run: () => Promise<unknown>): Promise<HttpException> {
  try {
    await run();
  } catch (error) {
    if (error instanceof HttpException) return error;
    throw error;
  }
  throw new Error("expected the call to fail");
}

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
      findMany: async ({ where }: { where?: { workspaceId?: string; wabaId?: string } } = {}) =>
        connections.filter(
          (row) => (!where?.workspaceId || row.workspaceId === where.workspaceId) && (!where?.wabaId || row.wabaId === where.wabaId),
        ),
      findUnique: async ({ where }: { where: { id?: string; phoneNumberId?: string; wabaId?: string; workspaceId?: string; settingsId?: number } }) =>
        findConnection(where),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (connections.some((row) => row.phoneNumberId === data.phoneNumberId)) throw Object.assign(new Error("unique"), { code: "P2002", meta: { target: ["phoneNumberId"] } });
        if (data.isPrimary && connections.some((row) => row.workspaceId === data.workspaceId && row.isPrimary)) {
          throw Object.assign(new Error("unique"), { code: "P2002", meta: { target: "WhatsAppConnection_workspaceId_primary_key" } });
        }
        const row = {
          id: `conn-${connections.length + 1}`,
          tokenExpiresAt: null,
          connectedAt: new Date(),
          historyNote: null,
          businessId: null,
          displayNumber: null,
          verifiedName: null,
          source: "embedded_signup",
          label: null,
          isPrimary: false,
          ...data,
        };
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
