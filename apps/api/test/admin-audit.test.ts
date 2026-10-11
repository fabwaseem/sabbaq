import "reflect-metadata";
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { safeAuditMeta } from "../src/modules/common/audit";
import { adminLoginFailureMeta, listAdminAudit, parseAuditListQuery, type AuditListRow } from "../src/modules/admin/admin-audit";
import { AdminAuditController } from "../src/modules/admin/admin-audit.controller";
import { authorizeAdmin, missingAdminPerms } from "../src/modules/admin/admin-perm";
import { AdminSessionController } from "../src/modules/admin/admin-session.controller";
import { signAdminSession, type AdminUserRow, type AdminUserStore } from "../src/modules/admin/admin-users";
import { type AdminSessionStore } from "../src/modules/admin/admin-session";

const SECRET = "test-secret";
const PASSWORD = "correct-horse-battery-staple";

describe("admin audit", () => {
  it("records a login failure without a password key", async () => {
    const recorded: Array<{ action: string; meta?: Record<string, unknown> }> = [];
    const users = { openSession: async () => { throw new UnauthorizedException({ ok: false, error: "invalid" }); } };
    const controller = new AdminSessionController(users as never, {} as never, { record: async (input) => { recorded.push(input); } } as never);
    await expect(controller.session({ email: "owner@getsabbaq.com", password: PASSWORD }, { setHeader() {} } as never, { headers: {} } as never)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]?.action).toBe("admin.login_failed");
    expect(safeAuditMeta(adminLoginFailureMeta())).toEqual({ reason: "rejected" });
    expect(JSON.stringify(recorded[0])).not.toContain(PASSWORD);
    expect(JSON.stringify(recorded[0]?.meta)).not.toContain("password");
  });

  it("refuses audit to support", async () => {
    const support: AdminUserRow = { id: "adm_support", email: "support@getsabbaq.com", passwordHash: "x", role: "support", sessionVersion: 0, disabledAt: null };
    const store: AdminUserStore & AdminSessionStore = {
      adminUser: {
        count: async () => 1,
        findUnique: async () => support,
        create: async () => support,
        update: async () => support,
      },
      adminSession: {
        create: async () => null,
        findUnique: async () => ({ sid: "sid_support", adminUserId: support.id, expiresAt: new Date(Date.now() + 60_000), ip: null, userAgent: null, createdAt: new Date() }),
        delete: async () => null,
      },
    };
    const cookie = `sabbaq_admin=${signAdminSession(support, SECRET, { sid: "sid_support" })}`;
    await expect(authorizeAdmin({ method: "GET", cookieHeader: cookie, action: "audit.read", secret: SECRET, store })).rejects.toBeInstanceOf(ForbiddenException);
    expect(missingAdminPerms([AdminAuditController])).toEqual([]);
  });

  it("filters the list by actor and keeps workspace.create rows", async () => {
    const rows: AuditListRow[] = [
      { id: "a1", actorEmail: "owner@getsabbaq.com", action: "workspace.create", workspaceId: "ws_1", targetId: null, ip: null, createdAt: new Date("2026-10-10T00:00:00Z") },
      { id: "a2", actorEmail: "other@getsabbaq.com", action: "admin.login", workspaceId: null, targetId: null, ip: null, createdAt: new Date("2026-10-09T00:00:00Z") },
    ];
    const query = parseAuditListQuery({ actor: "Owner@GetSabbaq.com", action: "workspace.create" });
    const listed = await listAdminAudit({
      auditEvent: {
        findMany: async ({ where }) => rows.filter((row) => (!where.actorEmail || row.actorEmail === where.actorEmail) && (!where.action || row.action === where.action)),
        count: async ({ where }) => rows.filter((row) => (!where.actorEmail || row.actorEmail === where.actorEmail) && (!where.action || row.action === where.action)).length,
      },
    }, query);
    expect(listed.total).toBe(1);
    expect(listed.rows[0]?.action).toBe("workspace.create");
  });
});
