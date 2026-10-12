import { afterEach, describe, expect, it } from "vitest";
import { parseGmailForwardingConfirmation, readInboundBody } from "@sabbaq/core";
// The real Cloudflare worker signer, so a change on either side breaks this test.
// @ts-expect-error plain ESM JavaScript without types
import { forwardHeaders } from "../../../infra/email-worker/src/index.js";
import { DeskController } from "../src/modules/desk/desk.controller";
import type { DeskService } from "../src/modules/desk/desk.service";
import {
  InboundEmailService,
  checkInboundSignature,
  inboundAddressCandidates,
  signInboundBody,
  signInboundEnvelope,
} from "../src/modules/mail/inbound-email";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const SECRET = "test-inbound-secret";
const ADDRESS = "leads+gulf-homes-abc123def456@in.getsabbaq.com";

const previous = {
  mode: process.env.PRODUCT_MODE,
  enabled: process.env.INBOUND_EMAIL_ENABLED,
  secret: process.env.INBOUND_EMAIL_SECRET,
};

afterEach(() => {
  restore("PRODUCT_MODE", previous.mode);
  restore("INBOUND_EMAIL_ENABLED", previous.enabled);
  restore("INBOUND_EMAIL_SECRET", previous.secret);
});

const BAYUT_BODY = [
  "Name: Sarah Ahmed",
  "Phone: +971501234567",
  "Email: sarah@example.com",
  "Reference: BY-1234",
  "Message: Is this still available?",
].join("\r\n");

function mime(headers: Record<string, string | string[]>, body = BAYUT_BODY): Buffer {
  const lines: string[] = [];
  for (const [name, value] of Object.entries(headers)) {
    for (const item of Array.isArray(value) ? value : [value]) lines.push(`${name}: ${item}`);
  }
  return Buffer.from(`${lines.join("\r\n")}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}`);
}

const DIRECT = mime({
  From: "Bayut <leads@bayut.com>",
  To: ADDRESS,
  Subject: "New lead on Bayut",
  "Message-ID": "<direct-1@bayut.com>",
});

/** What Gmail auto-forward delivers: original headers, To: is the agent, the workspace address is only in the envelope. */
const FORWARDED = mime({
  From: "Bayut <leads@bayut.com>",
  To: "agent.dubai@gmail.com",
  Subject: "New lead on Bayut",
  "Message-ID": "<forwarded-1@bayut.com>",
});

const CONFIRMATION = mime(
  {
    From: "Gmail Team <forwarding-noreply@google.com>",
    To: ADDRESS,
    Subject: "(#987654321) Gmail Forwarding Confirmation - Receive Mail from agent.dubai@gmail.com",
    "Message-ID": "<confirm-1@google.com>",
  },
  [
    `agent.dubai@gmail.com has requested to automatically forward mail to your email address ${ADDRESS}.`,
    "Confirmation code: 987654321",
    "",
    "To allow agent.dubai@gmail.com to automatically forward mail to your address, please click the link below to confirm the request:",
    "",
    "https://mail-settings.google.com/mail/vf-%5BANGjdJ-abc%5D-xyz",
    "",
    "If you click the link and it appears to be broken, please copy and paste it into a new browser window.",
  ].join("\r\n"),
);

describe("worker signer and API verifier", () => {
  it("accepts what the worker signs, with the envelope", async () => {
    const headers = (await forwardHeaders(SECRET, new Uint8Array(FORWARDED), { to: ADDRESS, from: "agent.dubai@gmail.com" })) as Record<string, string>;
    const check = checkInboundSignature(FORWARDED, {
      sabbaq: headers["x-sabbaq-signature"],
      envelopeTo: headers["x-sabbaq-envelope-to"],
      envelopeFrom: headers["x-sabbaq-envelope-from"],
    }, SECRET);
    expect(check).toEqual({ ok: true, envelope: { to: ADDRESS, from: "agent.dubai@gmail.com" } });
  });

  it("rejects a modified envelope, a modified body, an unsigned request, and a legacy signature with envelope headers", () => {
    const envelope = { to: ADDRESS, from: "agent.dubai@gmail.com" };
    const v2 = `v2=${signInboundEnvelope(SECRET, FORWARDED, envelope)}`;
    const base = { sabbaq: v2, envelopeTo: envelope.to, envelopeFrom: envelope.from };
    expect(checkInboundSignature(FORWARDED, base, SECRET).ok).toBe(true);
    expect(checkInboundSignature(FORWARDED, { ...base, envelopeTo: "leads+other-abc123def456@in.getsabbaq.com" }, SECRET).ok).toBe(false);
    expect(checkInboundSignature(FORWARDED, { ...base, envelopeFrom: "someone@else.com" }, SECRET).ok).toBe(false);
    expect(checkInboundSignature(Buffer.concat([FORWARDED, Buffer.from("x")]), base, SECRET).ok).toBe(false);
    expect(checkInboundSignature(FORWARDED, { ...base, sabbaq: undefined }, SECRET).ok).toBe(false);
    expect(checkInboundSignature(FORWARDED, base, "other-secret").ok).toBe(false);
    // v2 without the envelope headers it covers
    expect(checkInboundSignature(FORWARDED, { sabbaq: v2 }, SECRET).ok).toBe(false);
    // A valid body-only (v1) signature cannot carry an added envelope
    const v1 = signInboundBody(SECRET, FORWARDED);
    expect(checkInboundSignature(FORWARDED, { sabbaq: v1 }, SECRET)).toEqual({ ok: true, envelope: null });
    expect(checkInboundSignature(FORWARDED, { sabbaq: v1, envelopeTo: ADDRESS }, SECRET).ok).toBe(false);
    expect(checkInboundSignature(FORWARDED, { sabbaq: v1, envelopeTo: ADDRESS, envelopeFrom: "" }, SECRET).ok).toBe(false);
  });

  it("the webhook answers 401 to a bad signature and never reaches the inbox", async () => {
    process.env.INBOUND_EMAIL_SECRET = SECRET;
    let accepted = 0;
    const inbound = { accept: async () => { accepted += 1; return { status: 200 }; } } as unknown as InboundEmailService;
    const controller = new DeskController(
      {} as DeskService,
      {} as WhatsAppService,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      inbound,
    );
    const headers: Record<string, string> = {
      "x-sabbaq-signature": `v2=${signInboundEnvelope(SECRET, FORWARDED, { to: ADDRESS, from: "a@b.com" })}`,
      "x-sabbaq-envelope-to": "leads+other-abc123def456@in.getsabbaq.com",
      "x-sabbaq-envelope-from": "a@b.com",
      "content-type": "message/rfc822",
    };
    const res = mockRes();
    await controller.inboundEmailWebhook(
      { rawBody: FORWARDED, ip: "203.0.113.20", header: (name: string) => headers[name.toLowerCase()] } as never,
      res as never,
    );
    expect(res.state.status).toBe(401);
    expect(accepted).toBe(0);

    headers["x-sabbaq-envelope-to"] = ADDRESS;
    const seen: unknown[] = [];
    const ok = new DeskController(
      {} as DeskService,
      {} as WhatsAppService,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      { accept: async (_raw: Buffer, _type: string, envelope: unknown) => { seen.push(envelope); return { status: 200 }; } } as unknown as InboundEmailService,
    );
    const res2 = mockRes();
    await ok.inboundEmailWebhook(
      { rawBody: FORWARDED, ip: "203.0.113.21", header: (name: string) => headers[name.toLowerCase()] } as never,
      res2 as never,
    );
    expect(res2.state.status).toBe(200);
    expect(seen).toEqual([{ to: ADDRESS, from: "a@b.com" }]);
  });
});

describe("workspace lookup", () => {
  it("tries the envelope first, then To, Cc, Delivered-To, X-Forwarded-To", () => {
    const read = readInboundBody(
      mime({
        From: "x@bayut.com",
        To: "agent@gmail.com",
        Cc: "boss@agency.ae",
        "Delivered-To": ["agent@gmail.com", "leads+from-header-aaaaaaaaaaaa@in.getsabbaq.com"],
        "X-Forwarded-To": "leads+fwd-bbbbbbbbbbbb@in.getsabbaq.com",
      }).toString("utf8"),
      "message/rfc822",
    );
    if ("error" in read) throw new Error("unreadable");
    expect(inboundAddressCandidates(ADDRESS, read.recipients).map((row) => row.slug)).toEqual(["gulf-homes", "from-header", "fwd"]);
    expect(inboundAddressCandidates(null, read.recipients).map((row) => row.slug)).toEqual(["from-header", "fwd"]);
  });

  it("direct mail: To: names the workspace", async () => {
    const { service, inserted, enqueued } = inbox();
    await expect(service.accept(DIRECT, "message/rfc822", null)).resolves.toEqual({ status: 200 });
    expect(inserted[0]).toMatchObject({ workspaceId: "ws-a", messageId: "direct-1@bayut.com", toAddress: ADDRESS });
    expect(enqueued).toEqual([inserted[0]?.id]);
  });

  it("Gmail-forwarded mail with a foreign To: is matched by the signed envelope recipient", async () => {
    const { service, inserted, enqueued, marks } = inbox();
    await expect(service.accept(FORWARDED, "message/rfc822", { to: ADDRESS, from: "agent.dubai@gmail.com" })).resolves.toEqual({ status: 200 });
    expect(inserted[0]).toMatchObject({ workspaceId: "ws-a", toAddress: `${ADDRESS}, agent.dubai@gmail.com` });
    expect(enqueued).toHaveLength(1);
    expect(marks).toEqual([]);
  });

  it("without the envelope the same forwarded mail stays unassigned (the old bug)", async () => {
    const { service, inserted, marks } = inbox();
    await service.accept(FORWARDED, "message/rfc822", null);
    expect(inserted[0]?.workspaceId).toBeNull();
    expect(marks[0]?.patch).toMatchObject({ lastError: "unknown_recipient" });
  });

  it("falls back to Delivered-To when there is no envelope", async () => {
    const { service, inserted } = inbox();
    const body = mime({ From: "leads@bayut.com", To: "agent@gmail.com", "Delivered-To": ADDRESS, "Message-ID": "<dt-1@bayut.com>" });
    await service.accept(body, "message/rfc822", null);
    expect(inserted[0]?.workspaceId).toBe("ws-a");
  });
});

describe("Gmail forwarding confirmation", () => {
  it("parses code, link and requester, and ignores lookalike senders and foreign links", () => {
    const read = readInboundBody(CONFIRMATION.toString("utf8"), "message/rfc822");
    if ("error" in read) throw new Error("unreadable");
    expect(parseGmailForwardingConfirmation(read)).toEqual({
      requester: "agent.dubai@gmail.com",
      code: "987654321",
      link: "https://mail-settings.google.com/mail/vf-%5BANGjdJ-abc%5D-xyz",
    });
    expect(parseGmailForwardingConfirmation({ ...read, from: "forwarding-noreply@google.com.evil.io" })).toBeNull();
    expect(
      parseGmailForwardingConfirmation({ ...read, text: "Confirmation code: 111222333\nhttps://evil.example/mail/vf-1" }),
    ).toEqual({ requester: "agent.dubai@gmail.com", code: "111222333", link: null });
  });

  it("is stored on the workspace inbox row, not treated as a lead, even when portal email is off", async () => {
    const { service, inserted, enqueued, marks } = inbox({ portalEmailEnabled: false });
    await expect(service.accept(CONFIRMATION, "message/rfc822", { to: ADDRESS, from: "forwarding-noreply@google.com" })).resolves.toEqual({ status: 200 });
    expect(inserted[0]?.workspaceId).toBe("ws-a");
    expect(enqueued).toEqual([]);
    expect(marks[0]?.patch).toMatchObject({
      status: "done",
      parseStatus: "forwarding_confirmation",
      portal: "gmail_forwarding",
      parsed: { kind: "gmail_forwarding_confirmation", code: "987654321", requester: "agent.dubai@gmail.com" },
      lastError: null,
    });
  });

  it("is kept for superadmin when no workspace matches", async () => {
    const { service, inserted, marks } = inbox();
    const stray = mime(
      {
        From: "Gmail Team <forwarding-noreply@google.com>",
        To: "leads+gone-cccccccccccc@in.getsabbaq.com",
        Subject: "(#123456789) Gmail Forwarding Confirmation - Receive Mail from x@gmail.com",
      },
      "Confirmation code: 123456789\r\nhttps://mail-settings.google.com/mail/vf-1",
    );
    await service.accept(stray, "message/rfc822", null);
    expect(inserted[0]?.workspaceId).toBeNull();
    expect(marks[0]?.patch).toMatchObject({ parseStatus: "forwarding_confirmation", lastError: "unknown_recipient" });
  });
});

function inbox(options: { portalEmailEnabled?: boolean } = {}) {
  process.env.PRODUCT_MODE = "1";
  process.env.INBOUND_EMAIL_ENABLED = "true";
  const inserted: Array<{ id: string; workspaceId: string | null; messageId: string; toAddress: string }> = [];
  const marks: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const enqueued: string[] = [];
  const prisma = {
    workspace: {
      findFirst: async ({ where }: { where: { slug: string; inboundEmailToken: string } }) =>
        where.slug === "gulf-homes" && where.inboundEmailToken === "abc123def456"
          ? { id: "ws-a", portalEmailEnabled: options.portalEmailEnabled ?? true }
          : null,
    },
    inboundEmail: {
      create: async ({ data }: { data: { workspaceId: string | null; messageId: string; toAddress: string } }) => {
        const row = { id: `mail-${inserted.length + 1}`, workspaceId: data.workspaceId, messageId: data.messageId, toAddress: data.toAddress };
        inserted.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        marks.push({ id: where.id, patch: data });
        return {};
      },
    },
  };
  const service = new InboundEmailService(prisma as unknown as PrismaService);
  service.attach({ enqueue: async (id: string) => { enqueued.push(id); } });
  return { service, inserted, marks, enqueued };
}

function mockRes() {
  const state = { status: 0 };
  const res = {
    state,
    status(code: number) {
      state.status = code;
      return res;
    },
    json() {
      return res;
    },
    send() {
      return res;
    },
    setHeader() {},
  };
  return res;
}

function restore(name: "PRODUCT_MODE" | "INBOUND_EMAIL_ENABLED" | "INBOUND_EMAIL_SECRET", value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
