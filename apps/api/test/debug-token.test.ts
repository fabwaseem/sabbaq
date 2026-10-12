import { afterEach, describe, expect, it } from "vitest";
import { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const original = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = original;
  delete process.env.META_APP_ID;
  delete process.env.WHATSAPP_APP_SECRET;
  delete process.env.WHATSAPP_GRAPH_VERSION;
});

describe("debug_token", () => {
  it("sends the app secret in a header and a proof, never in the URL", async () => {
    process.env.META_APP_ID = "app-id";
    process.env.WHATSAPP_APP_SECRET = "unit-app-secret";
    process.env.WHATSAPP_GRAPH_VERSION = "v21.0";
    let seen = "";
    let auth = "";
    globalThis.fetch = async (input, init) => {
      seen = String(input);
      auth = new Headers(init?.headers).get("authorization") ?? "";
      return new Response(JSON.stringify({ data: { is_valid: true, expires_at: 0, scopes: [] } }), { status: 200 });
    };
    const result = await new WhatsAppService().debugToken("unit-input-token");
    expect(result?.isValid).toBe(true);
    expect(seen).toContain("appsecret_proof=");
    expect(seen).not.toContain("unit-app-secret");
    expect(auth).toBe("Bearer app-id|unit-app-secret");
    expect(seen).not.toContain("access_token=");
  });

  it("returns null without throwing when the request fails", async () => {
    process.env.META_APP_ID = "app-id";
    process.env.WHATSAPP_APP_SECRET = "unit-app-secret";
    process.env.WHATSAPP_GRAPH_VERSION = "v21.0";
    globalThis.fetch = async () => {
      throw new Error("network down https://graph.facebook.com/debug_token?input_token=secret");
    };
    await expect(new WhatsAppService().debugToken("unit-input-token")).resolves.toBeNull();
  });
});
