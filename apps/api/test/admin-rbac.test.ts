import "reflect-metadata";
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { AdminMeController } from "../src/modules/admin/admin-me.controller";
import { authorizeAdmin, missingAdminPerms } from "../src/modules/admin/admin-perm";
import { AdminSessionController } from "../src/modules/admin/admin-session.controller";
import { signAdminSession, type AdminUserRow, type AdminUserStore } from "../src/modules/admin/admin-users";
import { type AdminSessionRow, type AdminSessionStore } from "../src/modules/admin/admin-session";
import { signDeskSession } from "../src/modules/auth/signed-session";

const SECRET = "test-secret";

function storeFor(user: AdminUserRow): AdminUserStore & AdminSessionStore {
  const session: AdminSessionRow = {
    sid: `sid_${user.id}`,
    adminUserId: user.id,
    expiresAt: new Date(Date.now() + 60_000),
    ip: null,
    userAgent: null,
    createdAt: new Date(),
  };
  return {
    adminUser: {
      count: async () => 1,
      findUnique: async ({ where }) => (user.email === where.email ? user : null),
      create: async () => user,
      update: async () => user,
    },
    adminSession: {
      create: async () => session,
      findUnique: async ({ where }) => (where.sid === session.sid ? session : null),
      delete: async () => session,
    },
  };
}

function cookieFor(user: AdminUserRow): string {
  return `sabbaq_admin=${signAdminSession(user, SECRET, { sid: `sid_${user.id}` })}`;
}

describe("admin rbac", () => {
  const owner: AdminUserRow = { id: "adm_owner", email: "owner@getsabbaq.com", passwordHash: "x", role: "owner", sessionVersion: 0, disabledAt: null };
  const support: AdminUserRow = { ...owner, id: "adm_support", email: "support@getsabbaq.com", role: "support" };
  const finance: AdminUserRow = { ...owner, id: "adm_finance", email: "finance@getsabbaq.com", role: "finance" };
  const ops: AdminUserRow = { ...owner, id: "adm_ops", email: "ops@getsabbaq.com", role: "ops" };
  const readonly: AdminUserRow = { ...owner, id: "adm_read", email: "read@getsabbaq.com", role: "readonly" };

  it("returns the signed-in role from each account", async () => {
    for (const user of [owner, support, finance, ops, readonly]) {
      const actor = await authorizeAdmin({
        method: "GET",
        cookieHeader: cookieFor(user),
        action: "overview.read",
        secret: SECRET,
        store: storeFor(user),
      });
      expect(actor.role).toBe(user.role);
      expect(actor.email).toBe(user.email);
    }
  });

  it("blocks finance from support, ops from kill switches, and a readonly mutation", async () => {
    await expect(
      authorizeAdmin({ method: "GET", cookieHeader: cookieFor(finance), action: "support.read", secret: SECRET, store: storeFor(finance) }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      authorizeAdmin({ method: "POST", cookieHeader: cookieFor(ops), action: "kill.write", secret: SECRET, store: storeFor(ops) }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      authorizeAdmin({ method: "POST", cookieHeader: cookieFor(readonly), action: "overview.read", secret: SECRET, store: storeFor(readonly) }),
    ).rejects.toMatchObject({ response: { error: "readonly" } });
  });

  it("rejects a brokerage session cookie", async () => {
    const desk = signDeskSession({ workspaceId: "ws", role: "owner", email: owner.email, superadmin: true, sessionVersion: 0 }, SECRET, Date.now() + 60_000);
    await expect(
      authorizeAdmin({ method: "GET", cookieHeader: `awwal_session=${desk}`, action: "overview.read", secret: SECRET, store: storeFor(owner) }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("requires a permission decorator on every console method", () => {
    class BareController {
      open() {
        return null;
      }
    }
    expect(missingAdminPerms([BareController])).toEqual(["BareController.open"]);
    expect(missingAdminPerms([AdminMeController, AdminSessionController])).toEqual([]);
  });
});
