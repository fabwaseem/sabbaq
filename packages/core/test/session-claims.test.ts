import { describe, expect, it } from "vitest";
import { switchWorkspaceClaims } from "../src";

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

  it("keeps the session id when a superadmin switches workspace", () => {
    expect(switchWorkspaceClaims({ ...admin, sessionVersion: 3, sid: "sid-a" }, "north")).toEqual({
      ...admin,
      workspaceId: "north",
      sessionVersion: 3,
      sid: "sid-a",
    });
  });
});
