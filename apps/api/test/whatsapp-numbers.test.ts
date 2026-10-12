import { HttpException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { CryptoService } from "../src/modules/crypto/crypto.service";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import { OnboardingService, primaryConnection } from "../src/modules/onboarding/onboarding";
import { whatsappNumberCap } from "../src/modules/billing/plan-limits";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const originalFetch = globalThis.fetch;
const envKeys = [
  "META_APP_ID",
  "META_ES_CONFIG_ID",
  "WHATSAPP_APP_SECRET",
  "DATA_ENCRYPTION_KEY",
  "WHATSAPP_GRAPH_VERSION",
  "PUBLIC_WEBHOOK_BASE_URL",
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

type Row = Record<string, unknown> & { id: string; workspaceId: string; phoneNumberId: string; wabaId: string; isPrimary?: boolean; label?: string | null };

describe("more than one WhatsApp number", () => {
  it("caps numbers by plan, with an unknown plan treated as the trial", () => {
    expect(whatsappNumberCap(undefined)).toBe(1);
    expect(whatsappNumberCap("trial")).toBe(1);
    expect(whatsappNumberCap("Starter")).toBe(1);
    expect(whatsappNumberCap("growth")).toBe(1);
    expect(whatsappNumberCap("scale")).toBe(3);
    expect(whatsappNumberCap("constructor")).toBe(1);
  });

  it("returns plan_limit for Starter's second signup before any Meta call", async () => {
    productEnv();
    const db = numbersDb("starter");
    db.rows.push(row("conn-1", "ws-1", "pn-1", "waba-1", true));
    const calls = metaFetch();
    const onboarding = service(db);
    const error = await failure(() => onboarding.complete({ code: "c", phoneNumberId: "pn-2", wabaId: "waba-1", label: "Leasing" }, "ws-1"));
    expect(error.getStatus()).toBe(403);
    expect(error.getResponse()).toMatchObject({ code: "plan_limit", field: "numbers", limit: 1 });
    expect(calls).toHaveLength(0);
    expect(db.rows).toHaveLength(1);
  });

  it("allows one number on a standard or founding trial, then Scale's cap after go-live", async () => {
    productEnv();
    const db = numbersDb("trial");
    db.rows.push(row("conn-1", "ws-1", "pn-1", "waba-1", true));
    const onboarding = service(db);
    metaFetch();
    const standard = await failure(() => onboarding.complete({ code: "c", phoneNumberId: "pn-2", wabaId: "waba-1", label: "Leasing" }, "ws-1"));
    expect(standard.getResponse()).toMatchObject({ code: "plan_limit", field: "numbers", limit: 1 });
    db.state.founding = true;
    const founding = await failure(() => onboarding.complete({ code: "c", phoneNumberId: "pn-2", wabaId: "waba-1", label: "Leasing" }, "ws-1"));
    expect(founding.getResponse()).toMatchObject({ code: "plan_limit", field: "numbers", limit: 1 });
    db.state.plan = "scale";
    db.state.billingStatus = "active";
    const second = await onboarding.complete({ code: "c", phoneNumberId: "pn-2", wabaId: "waba-1", label: "Leasing" }, "ws-1");
    expect(second.numberLimit).toBe(3);
    expect(second.numbers).toHaveLength(2);
  });

  it("stores a second number on Scale, keeps the first primary, and reconnect updates the same row", async () => {
    productEnv();
    const db = numbersDb("scale");
    const onboarding = service(db);
    metaFetch();

    const first = await onboarding.complete({ code: "c", phoneNumberId: "pn-1", wabaId: "waba-1" }, "ws-1");
    expect(first.numbers).toHaveLength(1);
    expect(first.isPrimary).toBe(true);
    expect(first.numberLimit).toBe(3);

    const unnamed = await failure(() => onboarding.complete({ code: "c", phoneNumberId: "pn-2", wabaId: "waba-1" }, "ws-1"));
    expect(unnamed.getResponse()).toMatchObject({ code: "label_required" });

    const second = await onboarding.complete({ code: "c", phoneNumberId: "pn-2", wabaId: "waba-1", label: "Leasing" }, "ws-1");
    expect(second.phoneNumberId).toBe("pn-1");
    expect(second.numbers.map((number) => [number.phoneNumberId, number.isPrimary, number.label])).toEqual([
      ["pn-1", true, null],
      ["pn-2", false, "Leasing"],
    ]);

    const taken = await failure(() => onboarding.complete({ code: "c", phoneNumberId: "pn-3", wabaId: "waba-2", label: " leasing " }, "ws-1"));
    expect(taken.getResponse()).toMatchObject({ code: "label_taken" });
    const long = await failure(() => onboarding.complete({ code: "c", phoneNumberId: "pn-3", wabaId: "waba-2", label: "x".repeat(41) }, "ws-1"));
    expect(long.getResponse()).toMatchObject({ code: "invalid_label" });

    const id = db.rows.find((item) => item.phoneNumberId === "pn-2")?.id;
    await onboarding.complete({ code: "c", phoneNumberId: "pn-2", wabaId: "waba-1" }, "ws-1");
    expect(db.rows).toHaveLength(2);
    expect(db.rows.find((item) => item.phoneNumberId === "pn-2")?.id).toBe(id);
    expect(db.rows.find((item) => item.phoneNumberId === "pn-2")?.label).toBe("Leasing");
    expect(db.rows.filter((item) => item.isPrimary)).toHaveLength(1);
  });

  it("refuses a WABA that another workspace already uses", async () => {
    productEnv();
    const db = numbersDb("scale");
    db.rows.push(row("conn-x", "ws-other", "pn-x", "waba-shared", true));
    const calls = metaFetch();
    const error = await failure(() => service(db).complete({ code: "c", phoneNumberId: "pn-new", wabaId: "waba-shared" }, "ws-1"));
    expect(error.getResponse()).toMatchObject({ code: "waba_taken" });
    expect(calls).toHaveLength(0);
  });

  it("sends from the number the lead wrote to, and falls back to the primary for an unknown one", async () => {
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    const crypto = new CryptoService();
    const db = numbersDb("scale");
    db.rows.push(
      { ...row("conn-1", "ws-1", "pn-1", "waba-1", true), accessTokenEnc: crypto.encrypt("token-1") },
      { ...row("conn-2", "ws-1", "pn-2", "waba-1", false), accessTokenEnc: crypto.encrypt("token-2") },
      { ...row("conn-3", "ws-2", "pn-3", "waba-3", true), accessTokenEnc: crypto.encrypt("token-3") },
    );
    const onboarding = new OnboardingService(db as unknown as PrismaService, crypto, new WhatsAppService());
    expect(await onboarding.context("ws-1", "pn-2")).toMatchObject({ phoneNumberId: "pn-2", accessToken: "token-2" });
    expect(await onboarding.context("ws-1")).toMatchObject({ phoneNumberId: "pn-1", accessToken: "token-1" });
    expect(await onboarding.context("ws-1", "pn-3")).toMatchObject({ phoneNumberId: "pn-1" });
  });

  it("routes two phones on one WABA and drops a WABA-only event they share", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = numbersDb("scale");
    db.rows.push(row("conn-1", "ws-1", "pn-1", "waba-1", true), row("conn-2", "ws-1", "pn-2", "waba-1", false), row("conn-3", "ws-2", "pn-3", "waba-2", true));
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    expect(await desk.workspaceForWebhook("pn-1", undefined, "waba-1")).toBe("ws-1");
    expect(await desk.workspaceForWebhook("pn-2", undefined, "waba-1")).toBe("ws-1");
    expect(await desk.workspaceForWebhook("pn-3", undefined, "waba-2")).toBe("ws-2");
    expect(await desk.workspaceForWebhook("", undefined, "waba-1")).toBeNull();
    expect(await desk.workspaceForWebhook("", undefined, "waba-2")).toBe("ws-2");
    expect(await desk.workspaceForWebhook("pn-1", undefined, "waba-2")).toBeNull();
  });

  it("treats the oldest row as primary when none is flagged", () => {
    const rows = [
      { id: "b", isPrimary: false, connectedAt: new Date("2026-02-01") },
      { id: "a", isPrimary: false, connectedAt: new Date("2026-01-01") },
    ];
    expect(primaryConnection(rows)?.id).toBe("a");
    expect(primaryConnection([...rows, { id: "c", isPrimary: true, connectedAt: new Date("2026-03-01") }])?.id).toBe("c");
    expect(primaryConnection([])).toBeNull();
  });
});

function productEnv() {
  process.env.META_APP_ID = "app-id";
  process.env.META_ES_CONFIG_ID = "config-id";
  process.env.WHATSAPP_APP_SECRET = "unit-app-secret";
  process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
  process.env.WHATSAPP_GRAPH_VERSION = "v21.0";
  delete process.env.PUBLIC_WEBHOOK_BASE_URL;
  process.env.PRODUCT_MODE = "1";
  process.env.ENCRYPTION_KEY_V2 = Buffer.alloc(32, 7).toString("base64");
  process.env.ENCRYPTION_SALT_V2 = Buffer.alloc(16, 9).toString("base64");
}

function metaFetch(): string[] {
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("oauth/access_token")) return json({ access_token: "exchanged-not-real" });
    if (url.includes("debug_token")) return json({ data: { is_valid: true, expires_at: 0, scopes: [] } });
    const phone = url.match(/\/(pn-\d+)\?/);
    if (phone) return json({ display_phone_number: `+971 50 000 000${phone[1].slice(-1)}`, verified_name: "Desk" });
    return json({ success: true });
  };
  return calls;
}

function service(db: ReturnType<typeof numbersDb>) {
  return new OnboardingService(db as unknown as PrismaService, new CryptoService(), new WhatsAppService());
}

function row(id: string, workspaceId: string, phoneNumberId: string, wabaId: string, isPrimary: boolean): Row {
  return {
    id,
    workspaceId,
    settingsId: null,
    phoneNumberId,
    wabaId,
    isPrimary,
    label: null,
    accessTokenEnc: "enc",
    pinEnc: null,
    connectedAt: new Date(),
    tokenExpiresAt: null,
    historyNote: null,
  };
}

function numbersDb(plan: string) {
  const rows: Row[] = [];
  const state = { plan, billingStatus: plan === "trial" ? "trialing" : "active", founding: false };
  const matches = (item: Row, where: Record<string, unknown> = {}) =>
    Object.entries(where).every(([key, value]) => value === undefined || item[key] === value);
  return {
    rows,
    state,
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        slug: where.id,
        plan: state.plan,
        billingStatus: state.billingStatus,
        founding: state.founding,
        webhookOverride: false,
      }),
    },
    conversation: { findUnique: async () => null },
    whatsAppConnection: {
      findMany: async ({ where }: { where?: Record<string, unknown> } = {}) => rows.filter((item) => matches(item, where)),
      findUnique: async ({ where }: { where: Record<string, unknown> }) => rows.find((item) => matches(item, where)) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (rows.some((item) => item.phoneNumberId === data.phoneNumberId)) throw Object.assign(new Error("unique"), { code: "P2002", meta: { target: ["phoneNumberId"] } });
        const created = { id: `conn-${rows.length + 1}`, label: null, isPrimary: false, ...data } as Row;
        rows.push(created);
        return created;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const found = rows.find((item) => item.id === where.id);
        if (!found) throw new Error("missing");
        Object.assign(found, data);
        return found;
      },
    },
  };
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
