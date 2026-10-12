import { createHmac } from "crypto";
import { afterEach, describe, expect, it } from "vitest";
import { DeskController } from "../src/modules/desk/desk.controller";
import type { DeskService } from "../src/modules/desk/desk.service";
import { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const previousSecret = process.env.WHATSAPP_APP_SECRET;

afterEach(() => {
  if (previousSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
  else process.env.WHATSAPP_APP_SECRET = previousSecret;
});

function sign(secret: string, raw: Buffer): string {
  return `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
}

function mockRes() {
  const state = { status: 0, sent: "" as unknown };
  const res = {
    status(code: number) {
      state.status = code;
      return this;
    },
    send(body: unknown) {
      state.sent = body;
      return this;
    },
    json(body: unknown) {
      state.sent = body;
      return this;
    },
    setHeader() {
      return this;
    },
  };
  return { res, state };
}

describe("whatsapp.signatureOk", () => {
  it("accepts only the raw body and rejects a different length without throwing", () => {
    process.env.WHATSAPP_APP_SECRET = "app-secret";
    const whatsapp = new WhatsAppService();
    const raw = Buffer.from('{"entry":[]} ');
    const compact = Buffer.from(JSON.stringify({ entry: [] }));
    expect(compact.equals(raw)).toBe(false);
    const header = sign("app-secret", raw);
    expect(whatsapp.signatureOk(raw, header)).toBe(true);
    expect(whatsapp.signatureOk(compact, header)).toBe(false);
    expect(whatsapp.signatureOk(raw, sign("app-secret", compact))).toBe(false);
    expect(whatsapp.signatureOk(raw, "sha256=abc")).toBe(false);
    expect(whatsapp.signatureOk(raw, header.slice(0, -1))).toBe(false);
  });
});

describe("webhook signature before ingest", () => {
  it("rejects a missing raw body and a signature of the re-serialized body on both routes", async () => {
    process.env.WHATSAPP_APP_SECRET = "app-secret";
    const whatsapp = new WhatsAppService();
    const raw = Buffer.from('{"entry":[]} ');
    const body = { entry: [] };
    const compact = Buffer.from(JSON.stringify(body));
    let ingested = 0;
    const desk = {
      workspaceForWebhook: async () => "ws",
      ingest: async () => {
        ingested += 1;
      },
    } as unknown as DeskService;
    const controller = new DeskController(desk, whatsapp);
    const req = { rawBody: raw, body, ip: "203.0.113.8", header: () => undefined };

    const wrong = mockRes();
    await controller.inboundWebhook(req as never, sign("app-secret", compact), wrong.res as never);
    expect(wrong.state.status).toBe(401);
    expect(wrong.state.sent).toBe("Invalid signature");

    const wrongSlug = mockRes();
    await controller.inboundWebhookForWorkspace(req as never, sign("app-secret", compact), "north", wrongSlug.res as never);
    expect(wrongSlug.state.status).toBe(401);

    const missing = mockRes();
    await controller.inboundWebhook(
      { body, ip: "203.0.113.8", header: () => undefined } as never,
      sign("app-secret", raw),
      missing.res as never,
    );
    expect(missing.state.status).toBe(401);

    const missingSlug = mockRes();
    await controller.inboundWebhookForWorkspace(
      { body, ip: "203.0.113.8", header: () => undefined } as never,
      sign("app-secret", raw),
      "north",
      missingSlug.res as never,
    );
    expect(missingSlug.state.status).toBe(401);
    expect(ingested).toBe(0);

    const ok = mockRes();
    await controller.inboundWebhook(req as never, sign("app-secret", raw), ok.res as never);
    expect(ok.state.status).toBe(200);
    const okSlug = mockRes();
    await controller.inboundWebhookForWorkspace(req as never, sign("app-secret", raw), "north", okSlug.res as never);
    expect(okSlug.state.status).toBe(200);
    expect(ingested).toBe(0);
  });
});
