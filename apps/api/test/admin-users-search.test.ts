import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { adminCan } from "@sabbaq/core";
import { accountDisabled, disablePatch, filterAdminUsers, membershipRoleChange, presentAdminUser, resetAuditMeta } from "../src/admin/admin-users-query";
import { AdminUsersController } from "../src/admin/users.controller";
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

  it("refuses the last owner and a superadmin, bumps the session, and keeps the reset link out of the audit", async () => {
    expect(membershipRoleChange({ role: "agent", currentRole: "owner", ownerCount: 1, homeWorkspace: true }).ok).toBe(false);
    expect(disablePatch({ superadmin: true, sessionVersion: 2 }, new Date()).ok).toBe(false);
    expect(disablePatch({ superadmin: false, sessionVersion: 2 }, new Date("2026-10-10T00:00:00Z"))).toMatchObject({
      ok: true,
      data: { sessionVersion: 3 },
    });
    expect(resetAuditMeta({ emailed: true, link: "https://secret.example/reset" })).toEqual({ emailed: true });
    expect(accountDisabled({ disabledAt: new Date() })).toBe(true);
    const updates: unknown[] = [];
    const audits: unknown[] = [];
    const controller = new AdminUsersController(
      {
        user: {
          findUnique: async () => ({ id: "usr_1", superadmin: true, sessionVersion: 1, emailVerifiedAt: null, workspaceId: "ws_1" }),
          update: async (args: { data: unknown }) => { updates.push(args.data); },
        },
      } as never,
      { record: async (input: unknown) => { audits.push(input); } } as never,
      { adminReset: async () => ({ emailed: true, link: "https://secret.example/reset" }) } as never,
    );
    await expect(controller.disable({ adminActor: { email: "ops@getsabbaq.com" } } as never, "usr_1")).rejects.toBeInstanceOf(ForbiddenException);
    await controller.reset({ adminActor: { email: "ops@getsabbaq.com" } } as never, "usr_1");
    expect(JSON.stringify(audits)).not.toContain("https://secret");
    expect(updates).toEqual([]);
  });
});
