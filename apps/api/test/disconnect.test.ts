import { afterEach, describe, expect, it } from "vitest";
import { CryptoService } from "../src/crypto.service";
import { OnboardingService } from "../src/onboarding";
import type { PrismaService } from "../src/prisma.service";
import { WhatsAppService } from "../src/whatsapp";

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
      deleteMany: async () => {
        setStored(false);
        return { count: 1 };
      },
    },
  };
  return new OnboardingService(prisma as unknown as PrismaService, crypto, new WhatsAppService());
}
