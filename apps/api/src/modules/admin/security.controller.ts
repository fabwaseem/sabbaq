import { BadRequestException, Body, Controller, Get, Header, Param, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { PrismaService } from "../common/prisma.service";
import { withSystemScope } from "../workspace/workspace-scope";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { ipAllowed, retentionCutoff } from "./security-policy";

@Controller("admin/security")
@UseGuards(AdminSessionGuard)
export class AdminSecurityController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
  ) {}

  @Get("sessions")
  @Header("Cache-Control", "no-store")
  @AdminPerm("audit.read")
  async sessions() {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const rows = await this.prisma.adminSession.findMany({ where: { createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 100 });
    return { ok: true as const, rows };
  }

  @Post("sessions/:sid/revoke")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.write")
  async revoke(@Req() req: Request & { adminActor?: AdminActor }, @Param("sid") sid: string) {
    if (sid === req.adminActor?.sid) throw new BadRequestException({ ok: false, error: "current" });
    await this.prisma.adminSession.delete({ where: { sid } });
    return { ok: true as const };
  }

  @Get("requests")
  @Header("Cache-Control", "no-store")
  @AdminPerm("audit.read")
  async requests() {
    const rows = await this.prisma.dataRequest.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
    return { ok: true as const, rows };
  }

  @Post("requests")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.write")
  async openRequest(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: { workspaceId?: string; kind?: string; note?: string }) {
    const kind = body.kind === "delete" || body.kind === "export" ? body.kind : "";
    const workspaceId = body.workspaceId?.trim() ?? "";
    if (!kind || !workspaceId) throw new BadRequestException({ ok: false, error: "request" });
    const row = await this.prisma.dataRequest.create({
      data: { workspaceId, kind, requestedBy: req.adminActor?.email ?? "", note: (body.note ?? "").trim().slice(0, 200) },
    });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "compliance.request", targetId: row.id, meta: { kind } });
    return { ok: true as const, id: row.id };
  }

  @Post("requests/:id/close")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.write")
  async closeRequest(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { status?: string }) {
    const status = body.status === "rejected" ? "rejected" : "done";
    await this.prisma.dataRequest.update({ where: { id }, data: { status, closedAt: new Date() } });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "compliance.request", targetId: id, meta: { status } });
    return { ok: true as const };
  }

  @Get("dpa")
  @Header("Cache-Control", "no-store")
  @AdminPerm("audit.read")
  async dpa() {
    const setting = await this.prisma.platformSetting.findUnique({ where: { key: "legal.dpa_version" } });
    const version = setting?.value ?? "";
    const rows = await this.prisma.workspace.findMany({
      select: { id: true, slug: true, dpaAcceptedAt: true, dpaVersion: true, termsAcceptedAt: true, termsVersion: true },
    });
    return { ok: true as const, version, missing: rows.filter((row) => !version || row.dpaVersion !== version || !row.dpaAcceptedAt) };
  }

  @Get("pii")
  @Header("Cache-Control", "no-store")
  @AdminPerm("audit.read")
  async pii(@Query("actor") actor?: string) {
    const rows = await this.prisma.piiAccessLog.findMany({
      where: actor ? { actorEmail: actor } : undefined,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return { ok: true as const, rows };
  }

  @Put("allowlist")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.write")
  async allowlist(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: { list?: string }) {
    const list = (body.list ?? "").trim();
    const ip = req.header("cf-connecting-ip") ?? "";
    if (list && !ipAllowed(list, ip)) throw new BadRequestException({ ok: false, error: "ip" });
    const actor = req.adminActor?.email ?? "";
    await this.prisma.platformSetting.upsert({
      where: { key: "security.ip_allowlist" },
      update: { value: list, updatedBy: actor },
      create: { key: "security.ip_allowlist", value: list, updatedBy: actor },
    });
    await this.audit.record({ actorEmail: actor, action: "settings.put", targetId: "security.ip_allowlist", meta: { count: list ? list.split(",").filter(Boolean).length : 0 } });
    return { ok: true as const };
  }

  @Post("retention/run")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.write")
  async retain(@Req() req: Request & { adminActor?: AdminActor }) {
    const setting = this.prisma.platformSetting?.findUnique ? await this.prisma.platformSetting.findUnique({ where: { key: "retention.months" } }) : null;
    const months = Number(setting?.value);
    const cutoff = retentionCutoff(Number.isInteger(months) && months > 0 ? months : 24, new Date());
    const run = await this.prisma.retentionRun.create({ data: {} });
    const count = await withSystemScope(async () => {
      const disputes = await this.prisma.dataRequest.findMany({ where: { kind: "delete", status: "open" }, select: { workspaceId: true } });
      const blocked = new Set(disputes.map((row) => row.workspaceId));
      const rows = await this.prisma.conversation.findMany({ where: { lastInboundAt: { lt: cutoff } }, select: { id: true, workspaceId: true } });
      let updated = 0;
      for (const row of rows) {
        if (blocked.has(row.workspaceId)) continue;
        await this.prisma.conversation.update({ where: { id: row.id }, data: { leadPhone: `redacted:${row.id}`, leadName: null } });
        updated += 1;
      }
      return updated;
    });
    await this.prisma.retentionRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), conversationsAnonymised: count } });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "compliance.retention", targetId: run.id, meta: { count } });
    return { ok: true as const, count };
  }
}
