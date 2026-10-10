import { describe, expect, it } from "vitest";
import { adminCan } from "@sabbaq/core";
import { filterAdminUsers, presentAdminUser } from "../src/admin/admin-users-query";
import { isAdminKeyPath } from "../src/desk.guard";

describe("admin users", () => {
  it("searches email without case and shows every membership", () => {
    const rows = filterAdminUsers(
      [
        { email: "Owner@North.example" },
        { email: "other@south.example" },
      ],
      "owner@north",
    );
    expect(rows).toEqual([{ email: "Owner@North.example" }]);
    const user = presentAdminUser({
      id: "usr_1",
      email: "owner@north.example",
      role: "owner",
      disabledAt: null,
      memberships: [
        { id: "m1", workspaceId: "ws_1", role: "owner", workspaceName: "North" },
        { id: "m2", workspaceId: "ws_2", role: "agent", workspaceName: "South" },
      ],
    });
    expect(user.memberships).toHaveLength(2);
    expect(user.memberships[1]?.roleMismatch).toBe(true);
    expect(adminCan("finance", "user.read")).toBe(false);
    expect(isAdminKeyPath("/v1/admin/users/usr_1")).toBe(true);
  });
});
