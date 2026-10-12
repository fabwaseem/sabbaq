import { UnauthorizedException } from "@nestjs/common";
import { hash } from "bcryptjs";
import { describe, expect, it, vi } from "vitest";
import { AdminSessionController } from "../src/modules/admin/admin-session.controller";
import { isAdminKeyPath, isAdminSessionPath } from "../src/modules/desk/desk.guard";
import {
  DUMMY_PASSWORD_HASH,
  authenticateAdmin,
  bootstrapAdminOwner,
  readAdminSession,
  signAdminSession,
  type AdminUserRow,
  type AdminUserStore,
  type AdminUsers,
} from "../src/modules/admin/admin-users";

const EMAIL = "owner@getsabbaq.com";
const PASSWORD = "correct-horse-battery-staple";

function memoryStore(seed: AdminUserRow[] = []): AdminUserStore & { rows: AdminUserRow[] } {
  const rows = [...seed];
  return {
    rows,
    adminUser: {
      count: async () => rows.length,
      findUnique: async ({ where }) => rows.find((row) => row.email === where.email) ?? null,
      create: async ({ data }) => {
        if (rows.some((row) => row.email === data.email)) {
          throw { code: "P2002", meta: { target: ["email"] } };
        }
        const row: AdminUserRow = {
          id: `adm_${rows.length + 1}`,
          email: data.email,
          passwordHash: data.passwordHash,
          role: data.role,
          sessionVersion: 0,
          disabledAt: null,
        };
        rows.push(row);
        return row;
      },
      update: async ({ where, data }) => {
        const row = rows.find((item) => item.id === where.id);
        if (!row) throw new Error("missing");
        return { ...row, ...data };
      },
    },
  };
}

describe("admin users", () => {
  it("bootstraps one owner and does not log the password", async () => {
    const store = memoryStore();
    const lines: string[] = [];
    const first = await bootstrapAdminOwner({
      store,
      email: ` ${EMAIL} `,
      password: PASSWORD,
      superadminEmail: EMAIL,
      info: (message) => lines.push(message),
    });
    expect(first).toBe("created");
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]?.role).toBe("owner");
    expect(store.rows[0]?.passwordHash).not.toBe(PASSWORD);
    expect(lines.join("\n")).toContain(EMAIL);
    expect(lines.join("\n")).not.toContain(PASSWORD);

    const hashBefore = store.rows[0]?.passwordHash;
    const second = await bootstrapAdminOwner({
      store,
      email: EMAIL,
      password: "a-different-password-value",
      superadminEmail: EMAIL,
      info: (message) => lines.push(message),
    });
    expect(second).toBe("skipped");
    expect(store.rows[0]?.passwordHash).toBe(hashBefore);
    expect(lines.join("\n")).not.toContain("a-different-password-value");
  });

  it("treats a unique violation as already bootstrapped", async () => {
    const store = memoryStore();
    store.adminUser!.count = async () => 0;
    store.adminUser!.create = async () => {
      throw { code: "P2002", meta: { target: ["email"] } };
    };
    await expect(
      bootstrapAdminOwner({ store, email: EMAIL, password: PASSWORD, superadminEmail: EMAIL }),
    ).resolves.toBe("skipped");
  });

  it("rejects a wrong password with a dummy compare when the account is missing", async () => {
    const seen: string[] = [];
    const result = await authenticateAdmin({
      store: memoryStore(),
      email: "missing@getsabbaq.com",
      password: "not-the-password",
      comparePassword: async (_password, passwordHash) => {
        seen.push(passwordHash);
        return false;
      },
    });
    expect(result).toEqual({ ok: false, error: "invalid" });
    expect(seen).toEqual([DUMMY_PASSWORD_HASH]);
  });

  it("rejects a disabled owner and signs a session for a valid password", async () => {
    const passwordHash = await hash(PASSWORD, 4);
    const store = memoryStore([
      {
        id: "adm_owner",
        email: EMAIL,
        passwordHash,
        role: "owner",
        sessionVersion: 2,
        disabledAt: null,
      },
    ]);
    const bad = await authenticateAdmin({ store, email: EMAIL, password: "wrong-password-here" });
    expect(bad).toEqual({ ok: false, error: "invalid" });

    store.rows[0]!.disabledAt = new Date();
    const disabled = await authenticateAdmin({ store, email: EMAIL, password: PASSWORD });
    expect(disabled).toEqual({ ok: false, error: "disabled" });

    store.rows[0]!.disabledAt = null;
    const good = await authenticateAdmin({ store, email: EMAIL, password: PASSWORD });
    expect(good.ok).toBe(true);
    if (!good.ok) return;
    const token = signAdminSession(good.user, "test-secret", { sid: "sid_owner" });
    expect(readAdminSession(token, "test-secret")?.role).toBe("owner");
    expect(readAdminSession(token, "test-secret")?.sid).toBe("sid_owner");
    expect(readAdminSession(token, "other-secret")).toBeNull();
  });

  it("sets an httpOnly cookie and does not echo the token", async () => {
    const users = {
      openSession: vi.fn(async (_email: string, password: string) => {
        if (password !== PASSWORD) throw new UnauthorizedException({ ok: false, error: "invalid" });
        return "v1.token.sig";
      }),
    } as unknown as AdminUsers;
    const controller = new AdminSessionController(users, {} as never);
    const headers: Record<string, string> = {};
    const res = { setHeader: (name: string, value: string) => { headers[name] = value; } };
    const body = await controller.session({ email: EMAIL, password: PASSWORD }, res as never);
    expect(body).toEqual({ ok: true });
    expect(JSON.stringify(body)).not.toContain("v1.token.sig");
    expect(headers["Set-Cookie"]).toContain("sabbaq_admin=v1.token.sig");
    expect(headers["Set-Cookie"]).toContain("HttpOnly");
    expect(headers["Set-Cookie"]).toContain("SameSite=Lax");
    await expect(controller.session({ email: EMAIL, password: "nope" }, res as never)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("lets the admin key guard own the session route", () => {
    expect(isAdminSessionPath("/v1/admin/session")).toBe(true);
    expect(isAdminKeyPath("/v1/admin/session")).toBe(true);
    expect(isAdminKeyPath("/v1/admin/session/logout")).toBe(true);
  });
});
