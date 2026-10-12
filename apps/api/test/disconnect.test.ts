import { afterEach, describe, expect, it } from "vitest";
import { CryptoService } from "../src/modules/crypto/crypto.service";
import { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env.DATA_ENCRYPTION_KEY;
});

describe("disconnect unsubscribes the WABA", () => {
  it("deletes the subscribed app before deleting the stored token", async () => {
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    process.env.WHATSAPP_GRAPH_VERSION = "v21.0";
    const crypto = new CryptoService();
    const token = "unit-token-not-real";
    let stored = true;
    const row = connectionRow(crypto.encrypt(token));
    const calls: Array<{ url: string; method: string; authorization: string | null }> = [];
    globalThis.fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        authorization: headers.get("authorization"),
      });
      return new Response("{}", { status: 200 });
    };
    const onboarding = service(crypto, row, () => stored, (next) => {
      stored = next;
    });
    const status = await onboarding.disconnect();
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("DELETE");
    expect(calls[0].url).toBe("https://graph.facebook.com/v21.0/waba-1/subscribed_apps");
    expect(calls[0].authorization).toBe(`Bearer ${token}`);
    expect(status.connected).toBe(false);
    expect(stored).toBe(false);
  });

  it("still deletes the row when Meta refuses the unsubscribe", async () => {
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    process.env.WHATSAPP_GRAPH_VERSION = "v21.0";
    const crypto = new CryptoService();
    let stored = true;
    const notes: string[] = [];
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: "nope EAAnotarealtoken" } }), { status: 500 });
    const onboarding = service(crypto, connectionRow(crypto.encrypt("unit-token-not-real")), () => stored, (next) => {
      stored = next;
    });
    const log = (onboarding as unknown as { log: { warn: (message: unknown) => void } }).log;
    log.warn = (message) => notes.push(String(message));
    const status = await onboarding.disconnect();
    expect(status.connected).toBe(false);
    expect(stored).toBe(false);
    expect(notes.join("\n")).toContain("Could not unsubscribe WABA waba-1");
    expect(notes.join("\n")).toContain("[redacted]");
    expect(notes.join("\n")).not.toContain("EAAnotarealtoken");
    expect(notes.join("\n")).not.toContain("unit-token-not-real");
  });
});

describe("disconnect with more than one number", () => {
  it("promotes the oldest remaining number and keeps a shared WABA subscribed", async () => {
    process.env.DATA_ENCRYPTION_KEY = "unit-test-key";
    process.env.WHATSAPP_GRAPH_VERSION = "v21.0";
    const crypto = new CryptoService();
    const rows = [
      numberRow(crypto, "conn-a", "pn-a", "waba-1", true, "2026-01-01"),
      numberRow(crypto, "conn-b", "pn-b", "waba-1", false, "2026-02-01"),
      numberRow(crypto, "conn-c", "pn-c", "waba-2", false, "2026-03-01"),
    ];
    const calls: string[] = [];
    globalThis.fetch = async (input, init) => {
      calls.push(`${init?.method ?? "GET"} ${String(input)}`);
      return new Response("{}", { status: 200 });
    };
    const onboarding = new OnboardingService(multiDb(rows) as unknown as PrismaService, crypto, new WhatsAppService());

    const afterPrimary = await onboarding.disconnect("ws-1");
    expect(calls).toEqual([]);
    expect(rows.map((row) => row.id)).toEqual(["conn-b", "conn-c"]);
    expect(rows.find((row) => row.id === "conn-b")?.isPrimary).toBe(true);
    expect(afterPrimary.phoneNumberId).toBe("pn-b");
    expect(afterPrimary.numbers.map((number) => number.phoneNumberId)).toEqual(["pn-b", "pn-c"]);

    const afterOther = await onboarding.disconnect("ws-1", "pn-c");
    expect(calls).toEqual(["DELETE https://graph.facebook.com/v21.0/waba-2/subscribed_apps"]);
    expect(afterOther.numbers).toHaveLength(1);
    expect(rows[0]?.isPrimary).toBe(true);

    await expect(onboarding.disconnect("ws-1", "pn-elsewhere")).rejects.toMatchObject({ response: { code: "number_unknown" } });
    const last = await onboarding.disconnect("ws-1", "pn-b");
    expect(calls).toHaveLength(2);
    expect(last.connected).toBe(false);
    expect(last.numbers).toEqual([]);
  });
});

function numberRow(crypto: CryptoService, id: string, phoneNumberId: string, wabaId: string, isPrimary: boolean, day: string) {
  return {
    id,
    workspaceId: "ws-1",
    settingsId: null,
    phoneNumberId,
    wabaId,
    isPrimary,
    label: null,
    accessTokenEnc: crypto.encrypt(`token-${id}`),
    connectedAt: new Date(`${day}T00:00:00.000Z`),
    tokenExpiresAt: null,
    historyNote: null,
  };
}

function multiDb(rows: Array<ReturnType<typeof numberRow>>) {
  return {
    workspace: { findUnique: async () => ({ id: "ws-1", plan: "scale" }) },
    whatsAppConnection: {
      findMany: async ({ where }: { where: { workspaceId?: string } }) => rows.filter((row) => row.workspaceId === where.workspaceId),
      deleteMany: async ({ where }: { where: { id: string } }) => {
        const index = rows.findIndex((row) => row.id === where.id);
        if (index >= 0) rows.splice(index, 1);
        return { count: index >= 0 ? 1 : 0 };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = rows.find((item) => item.id === where.id);
        if (!row) throw new Error("missing");
        Object.assign(row, data);
        return row;
      },
    },
  };
}

function connectionRow(accessTokenEnc: string) {
  return {
    id: "conn-1",
    settingsId: 1,
    wabaId: "waba-1",
    phoneNumberId: "pn-1",
    accessTokenEnc,
    tokenExpiresAt: new Date("2026-12-01T00:00:00.000Z"),
    historyNote: null,
  };
}

function service(
  crypto: CryptoService,
  row: ReturnType<typeof connectionRow>,
  stored: () => boolean,
  setStored: (next: boolean) => void,
) {
  const prisma = {
    whatsAppConnection: {
      findUnique: async () => (stored() ? row : null),
      findMany: async () => (stored() ? [row] : []),
      deleteMany: async () => {
        setStored(false);
        return { count: 1 };
      },
    },
  };
  return new OnboardingService(prisma as unknown as PrismaService, crypto, new WhatsAppService());
}
