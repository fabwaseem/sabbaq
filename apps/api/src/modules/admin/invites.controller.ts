import { Controller, Get, Header, NotFoundException, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { presentInvites } from "./invites";

@Controller("admin/invites")
@UseGuards(AdminSessionGuard)
export class AdminInvitesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
  ) {}

  @Get("index")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.read")
  async list(@Query("open") open?: string) {
    const rows = await this.prisma.authToken.findMany({
      where: {
        kind: { in: ["invite", "reset", "verify"] },
        ...(open === "1" ? { usedAt: null } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, email: true, kind: true, expiresAt: true, usedAt: true },
    });
    return { ok: true as const, invites: presentInvites(rows) };
  }

  @Post(":id/revoke")
  @Header("Cache-Control", "no-store")
  @AdminPerm("user.write")
  async revoke(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const row = await this.prisma.authToken.findUnique({ where: { id }, select: { id: true, kind: true, usedAt: true } });
    if (!row || row.kind === "impersonate") throw new NotFoundException({ ok: false, error: "not_found" });
    const usedAt = row.usedAt ?? new Date();
    await this.prisma.authToken.update({ where: { id }, data: { usedAt } });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "invite.revoke", targetId: id });
    return { ok: true as const, usedAt: usedAt.toISOString() };
  }
}
