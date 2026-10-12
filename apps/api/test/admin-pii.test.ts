import { BadRequestException, ConflictException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { adminCan } from "@sabbaq/core";
import { AdminSupportController } from "../src/modules/admin/support.controller";
import { matchConversations, piiAccessRow, presentConversations, presentThread, retryDecision } from "../src/modules/admin/support";

describe("admin conversation search", () => {
  const rows = [
    { id: "cv_1", leadPhone: "+971501112233", leadName: "Sara", workspaceId: "ws_1", status: "new" },
    { id: "cv_2", leadPhone: "+97150111", leadName: "Prefix", workspaceId: "ws_1", status: "new" },
  ];

  it("matches a phone exactly, masks support, and caps an empty query at 50", () => {
    expect(matchConversations(rows, "+971501112233").map((row) => row.id)).toEqual(["cv_1"]);
    expect(matchConversations(rows, "+97150111").map((row) => row.id)).toEqual(["cv_2"]);
    const many = Array.from({ length: 60 }, (_, index) => ({ id: `cv_${index}`, leadPhone: "+971500000000", leadName: null }));
    expect(matchConversations(many, "")).toHaveLength(50);
    const support = presentConversations(rows, false);
    expect(support[0]?.leadPhone).toBe("••••2233");
    expect(support[0]?.leadPhone).toContain("•");
    expect(presentConversations(rows, true)[0]?.leadPhone).toBe("+971501112233");
    expect(adminCan("finance", "support.read")).toBe(false);
    expect(adminCan("owner", "support.unmask")).toBe(true);
  });

  it("requires a reason to unmask, caps the thread at 200, and drops token meta", async () => {
    const messages = Array.from({ length: 201 }, (_, index) => ({
      id: `m_${index}`,
      direction: "out",
      body: "hello",
      status: index === 0 ? "failed" : "sent",
      phone: "+971501112233",
      meta: { accessToken: "v2:secret", status: "failed" },
    }));
    const thread = presentThread({ messages, unmask: true });
    expect(thread.messages).toHaveLength(200);
    expect(thread.messages[0]?.status).toBe("failed");
    expect(JSON.stringify(thread)).not.toContain("accessToken");
    expect(JSON.stringify(thread)).not.toContain("v2:secret");
    const log = piiAccessRow({ actorEmail: "owner@getsabbaq.com", conversationId: "cv_1", reason: "ticket 12", body: "hello" });
    expect(log).toEqual({ actorEmail: "owner@getsabbaq.com", conversationId: "cv_1", reason: "ticket 12" });
    const controller = new AdminSupportController({} as never);
    await expect(controller.conversation({ adminActor: { role: "owner", email: "owner@getsabbaq.com" } } as never, "cv_1")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("retries a not_sent message once and refuses sent, paused, and closed windows", async () => {
    expect(retryDecision({ status: "sent", windowOpen: true, sendsKilled: false }).error).toBe("sent");
    expect(retryDecision({ status: "not_sent", windowOpen: true, sendsKilled: true }).error).toBe("sends_paused");
    expect(retryDecision({ status: "not_sent", windowOpen: false, sendsKilled: false }).error).toBe("window_closed");
    let created = 0;
    let updated = 0;
    const audits: Array<{ meta?: { messageId?: string; body?: string } }> = [];
    const controller = new AdminSupportController(
      {
        message: {
          findUnique: async () => ({ id: "m_1", status: "not_sent", conversation: { lastInboundAt: new Date() } }),
          create: async () => { created += 1; },
          update: async () => { updated += 1; },
        },
      } as never,
      { record: async (input: { meta?: { messageId?: string; body?: string } }) => { audits.push(input); } } as never,
    );
    const result = await controller.retry({ adminActor: { email: "ops@getsabbaq.com", role: "ops" } } as never, "m_1");
    expect(result).toEqual({ ok: true, resent: true });
    expect(created).toBe(0);
    expect(updated).toBe(1);
    expect(audits[0]?.meta).toEqual({ messageId: "m_1" });
    expect(JSON.stringify(audits)).not.toContain("hello");
    const closed = new AdminSupportController(
      { message: { findUnique: async () => ({ id: "m_1", status: "sent", conversation: { lastInboundAt: new Date() } }) } } as never,
      { record: async () => undefined } as never,
    );
    await expect(closed.retry({ adminActor: { email: "ops@getsabbaq.com", role: "ops" } } as never, "m_1")).rejects.toBeInstanceOf(ConflictException);
  });
});
