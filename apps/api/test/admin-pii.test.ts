import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { adminCan } from "@sabbaq/core";
import { AdminSupportController } from "../src/admin/support.controller";
import { matchConversations, piiAccessRow, presentConversations, presentThread } from "../src/admin/support";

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
});
