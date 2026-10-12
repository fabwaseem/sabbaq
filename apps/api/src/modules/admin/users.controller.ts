import { Body, Controller, ForbiddenException, Get, Header, NotFoundException, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { AuthService } from "../auth/auth.service";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { disablePatch, enablePatch, filterAdminUsers, membershipRoleChange, presentAdminUser, resetAuditMeta } from "./admin-users-query";

@Controller("admin/users")
@UseGuards(AdminSessionGuard)
export class AdminUsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
    private readonly auth: AuthService,
  ) {}

  @Get("index")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.read")
  async list(@Query("q") q?: string) {
    const rows = await this.prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, email: true, role: true, disabledAt: true, memberships: { select: { id: true } } },
    });
    return {
      ok: true as const,
      users: filterAdminUsers(rows, q).map((row) => ({
        id: row.id,
        email: row.email,
        role: row.role,
        disabledAt: row.disabledAt ? row.disabledAt.toISOString() : null,
        memberships: row.memberships.length,
      })),
    };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.read")
  async detail(@Param("id") id: string) {
    const row = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        role: true,
        disabledAt: true,
        memberships: { select: { id: true, workspaceId: true, role: true, workspace: { select: { name: true } } } },
      },
    });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    return {
      ok: true as const,
      user: presentAdminUser({
        ...row,
        memberships: row.memberships.map((membership) => ({
          id: membership.id,
          workspaceId: membership.workspaceId,
          role: membership.role,
          workspaceName: membership.workspace.name,
        })),
      }),
    };
  }

  @Post(":id/verify")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.write")
  async verify(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const row = await this.userRow(id);
    if (!row.emailVerifiedAt) await this.prisma.user.update({ where: { id }, data: { emailVerifiedAt: new Date() } });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "user.verify", targetId: id });
    return { ok: true as const };
  }

  @Post(":id/reset")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.write")
  async reset(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    await this.userRow(id);
    const sent = await this.auth.adminReset(id);
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "user.reset", targetId: id, meta: resetAuditMeta(sent) });
    return { ok: true as const, emailed: sent.emailed };
  }

  @Post(":id/revoke")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.write")
  async revoke(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const row = await this.userRow(id);
    await this.prisma.user.update({ where: { id }, data: { sessionVersion: row.sessionVersion + 1 } });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "user.revoke", targetId: id });
    return { ok: true as const };
  }

  @Post(":id/disable")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.write")
  async disable(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const row = await this.userRow(id);
    const next = disablePatch(row, new Date());
    if (!next.ok) throw new ForbiddenException({ ok: false, error: next.error });
    await this.prisma.user.update({ where: { id }, data: next.data });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "user.disable", targetId: id });
    return { ok: true as const, sessionVersion: next.data.sessionVersion };
  }

  @Post(":id/enable")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.write")
  async enable(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    await this.userRow(id);
    await this.prisma.user.update({ where: { id }, data: enablePatch() });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "user.enable", targetId: id });
    return { ok: true as const };
  }

  @Get(":id/logins")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.read")
  async logins(@Param("id") id: string) {
    await this.userRow(id);
    const rows = await this.prisma.loginEvent.findMany({
      where: { userId: id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, email: true, success: true, createdAt: true },
    });
    return { ok: true as const, logins: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })) };
  }

  @Get(":id/limits")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.read")
  async limits(@Param("id") id: string) {
    const row = await this.prisma.user.findUnique({ where: { id }, select: { email: true } });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    return { ok: true as const, emailKey: `login:email:${row.email.trim().toLowerCase()}` };
  }

  private async userRow(id: string) {
    const row = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, superadmin: true, sessionVersion: true, emailVerifiedAt: true, workspaceId: true },
    });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    return row;
  }
}

@Controller("admin/memberships")
@UseGuards(AdminSessionGuard)
export class AdminMembershipsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
  ) {}

  @Post(":id/role")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.write")
  async role(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { role?: string }) {
    const member = await this.prisma.membership.findUnique({
      where: { id },
      select: { id: true, role: true, workspaceId: true, user: { select: { id: true, role: true, workspaceId: true } } },
    });
    if (!member) throw new NotFoundException({ ok: false, error: "not_found" });
    const owners = await this.prisma.membership.count({ where: { workspaceId: member.workspaceId, role: "owner" } });
    const next = membershipRoleChange({
      role: body?.role ?? "",
      currentRole: member.role,
      ownerCount: owners,
      homeWorkspace: member.user.workspaceId === member.workspaceId,
    });
    if (!next.ok) throw new ForbiddenException({ ok: false, error: next.error });
    await this.prisma.membership.update({ where: { id }, data: { role: next.role } });
    if (next.updateUserRole) await this.prisma.user.update({ where: { id: member.user.id }, data: { role: next.role } });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "user.role", workspaceId: member.workspaceId, targetId: member.user.id, meta: { role: next.role } });
    return { ok: true as const, role: next.role, userRole: next.updateUserRole ? next.role : member.user.role };
  }
}
