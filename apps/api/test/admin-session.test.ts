import { createHmac } from "crypto";
import { UnauthorizedException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { authorizeAdmin } from "../src/modules/admin/admin-perm";
import { type AdminSessionRow, type AdminSessionStore } from "../src/modules/admin/admin-session";
import { AdminSessionController } from "../src/modules/admin/admin-session.controller";
import {
  ADMIN_COOKIE,
  ADMIN_PURPOSE,
  adminCookieOptions,
  readAdminSession,
  signAdminSession,
  writeAdminCookie,
  type AdminUserRow,
  type AdminUserStore,
} from "../src/modules/admin/admin-users";

const SECRET = "test-secret";
const owner: AdminUserRow = {
  id: "adm_owner",
  email: "owner@getsabbaq.com",
  passwordHash: "x",
  role: "owner",
  sessionVersion: 0,
  disabledAt: null,
};

function harness(user: AdminUserRow = owner, session?: Partial<AdminSessionRow> | null) {
  const row: AdminSessionRow = {
    sid: "sid_owner",
    adminUserId: user.id,
    expiresAt: new Date(Date.now() + 60_000),
    ip: "203.0.113.8",
    userAgent: "Test",
    createdAt: new Date(),
    ...session,
  };
  const deleted: string[] = [];
  const store: AdminUserStore & AdminSessionStore = {
    adminUser: {
      count: async () => 1,
      findUnique: async ({ where }) => (user.email === where.email ? user : null),
      create: async () => user,
      update: async () => user,
    },
    adminSession: {
      create: async () => row,
      findUnique: async ({ where }) => (session === null || where.sid !== row.sid ? null : row),
      delete: async ({ where }) => {
        deleted.push(where.sid);
      },
    },
  };
  return { store, deleted, row };
}

describe("admin session", () => {
  it("rejects a cookie with no session id", () => {
    const claims = { purpose: ADMIN_PURPOSE, adminUserId: owner.id, email: owner.email, role: "owner", sessionVersion: 0, exp: Date.now() + 60_000 };
    const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const sig = createHmac("sha256", SECRET).update(`${ADMIN_PURPOSE}.${body}`).digest("hex");
    expect(readAdminSession(`v1.${body}.${sig}`, SECRET)).toBeNull();
    expect(readAdminSession(signAdminSession(owner, SECRET, { sid: "sid_owner" }), SECRET)?.sid).toBe("sid_owner");
  });

  it("rejects a bumped version, a disabled account, and a missing session row", async () => {
    const live = harness();
    const cookie = `${ADMIN_COOKIE}=${signAdminSession(owner, SECRET, { sid: "sid_owner" })}`;
    await expect(authorizeAdmin({ method: "GET", cookieHeader: cookie, action: "overview.read", secret: SECRET, store: live.store })).resolves.toMatchObject({
      email: owner.email,
    });

    const bumped = harness({ ...owner, sessionVersion: 1 });
    await expect(
      authorizeAdmin({ method: "GET", cookieHeader: cookie, action: "overview.read", secret: SECRET, store: bumped.store }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const disabled = harness({ ...owner, disabledAt: new Date() });
    await expect(
      authorizeAdmin({ method: "GET", cookieHeader: cookie, action: "overview.read", secret: SECRET, store: disabled.store }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const gone = harness(owner, null);
    await expect(
      authorizeAdmin({ method: "GET", cookieHeader: cookie, action: "overview.read", secret: SECRET, store: gone.store }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("sets httpOnly, lax, and secure only for an https origin", () => {
    expect(adminCookieOptions(true)).toMatchObject({ httpOnly: true, sameSite: "lax", secure: true });
    expect(adminCookieOptions(false).secure).toBe(false);
    const headers: Record<string, string> = {};
    writeAdminCookie({ setHeader: (name, value) => { headers[name] = value; } }, "v1.token.sig", true);
    expect(headers["Set-Cookie"]).toContain("HttpOnly");
    expect(headers["Set-Cookie"]).toContain("SameSite=Lax");
    expect(headers["Set-Cookie"]).toContain("Secure");
  });

  it("deletes the session row on logout", async () => {
    const { store, deleted } = harness();
    const token = signAdminSession(owner, SECRET, { sid: "sid_owner" });
    const previous = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = SECRET;
    try {
      const headers: Record<string, string> = {};
      const controller = new AdminSessionController({} as never, store as never);
      const body = await controller.logout(
        { headers: { cookie: `${ADMIN_COOKIE}=${token}` } } as never,
        { setHeader: (name: string, value: string) => { headers[name] = value; } } as never,
      );
      expect(body).toEqual({ ok: true });
      expect(deleted).toEqual(["sid_owner"]);
      expect(headers["Set-Cookie"]).toContain("Max-Age=0");
    } finally {
      if (previous === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = previous;
    }
  });
});
