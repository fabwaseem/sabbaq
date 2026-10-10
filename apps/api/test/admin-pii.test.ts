import { describe, expect, it } from "vitest";
import { adminCan } from "@sabbaq/core";
import { matchConversations, presentConversations } from "../src/admin/support";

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
});
