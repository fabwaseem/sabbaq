import { describe, expect, it } from "vitest";
import { cleanMembershipId, switchWorkspaceClaims } from "../src";

describe("workspace switch", () => {
  const owner = { workspaceId: "demo", role: "owner", email: "a@b.co", superadmin: false };
  const admin = { ...owner, superadmin: true };

  it("lets a superadmin open another workspace", () => {
    expect(switchWorkspaceClaims(admin, "north")).toEqual({ ...admin, workspaceId: "north" });
  });

  it("refuses an owner and a blank workspace", () => {
    expect(switchWorkspaceClaims(owner, "north")).toBeNull();
    expect(switchWorkspaceClaims(admin, "  ")).toBeNull();
  });

  it("keeps the session version when a superadmin switches workspace", () => {
    expect(switchWorkspaceClaims({ ...admin, sessionVersion: 3 }, "north")).toEqual({
      ...admin,
      workspaceId: "north",
      sessionVersion: 3,
    });
  });

  it("drops the membership id when a superadmin switches, so the old role cannot follow", () => {
    expect(switchWorkspaceClaims({ ...admin, membershipId: "mb_1" }, "north")).not.toHaveProperty("membershipId");
  });

  it("keeps the session id when a superadmin switches workspace", () => {
    expect(switchWorkspaceClaims({ ...admin, sessionVersion: 3, sid: "sid-a" }, "north")).toEqual({
      ...admin,
      workspaceId: "north",
      sessionVersion: 3,
      sid: "sid-a",
    });
  });
});

describe("membership id claim", () => {
  it("keeps cuids and backfilled ids", () => {
    expect(cleanMembershipId("ckx1y2z3a0000abcd")).toBe("ckx1y2z3a0000abcd");
    expect(cleanMembershipId(" mb_0123abcd ")).toBe("mb_0123abcd");
  });

  it("drops anything else", () => {
    for (const value of ["", "a b", "x".repeat(65), "id;drop", 12, null, undefined, {}]) {
      expect(cleanMembershipId(value)).toBeUndefined();
    }
  });
});
