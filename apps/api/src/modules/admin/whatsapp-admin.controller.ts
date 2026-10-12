import { BadRequestException, Body, Controller, Get, Header, NotFoundException, Param, Post, Req, UseGuards } from "@nestjs/common";
import { adminCan } from "@sabbaq/core";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { DeskService } from "../desk/desk.service";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { oneWorkspace, presentNumber, refreshFromGraph } from "./whatsapp-admin";

@Controller("admin/whatsapp")
@UseGuards(AdminSessionGuard)
export class AdminWhatsappController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly desk: DeskService,
    private readonly audit: AuditLog,
  ) {}

  graph: (row: { wabaId: string }) => Promise<{ quality_rating?: string | null; messaging_limit_tier?: string | null; account_mode?: string | null }> = async () => ({});

  @Get("numbers")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.read")
  async numbers(@Req() req: Request & { adminActor?: AdminActor }) {
    const unmask = adminCan(req.adminActor?.role ?? "", "support.unmask");
    const rows = await this.prisma.whatsAppConnection.findMany({
      orderBy: { connectedAt: "desc" },
      select: {
        id: true,
        displayNumber: true,
        tokenExpiresAt: true,
        tokenIsValid: true,
        tokenInvalid: true,
        tokenCheckedAt: true,
        qualityRating: true,
      },
    });
    return { ok: true as const, numbers: rows.map((row) => presentNumber(row, unmask)) };
  }

  @Post("numbers/:id/refresh")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.write")
  async refresh(@Param("id") id: string) {
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { id }, select: { id: true, wabaId: true, accessTokenEnc: true } });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    const graph = await this.graph(row);
    const data = refreshFromGraph(graph);
    await this.prisma.whatsAppConnection.update({ where: { id }, data });
    return { ok: true as const, ...data };
  }

  @Get("templates")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.read")
  async templates(@Req() req: Request) {
    const workspaceId = typeof req.query.workspaceId === "string" ? req.query.workspaceId : "";
    const only = workspaceId ? oneWorkspace(workspaceId) : { ok: true as const, id: "" };
    if (!only.ok) throw new BadRequestException({ ok: false, error: only.error });
    const rows = await this.prisma.whatsAppTemplate.findMany({
      where: only.id ? { workspaceId: only.id } : undefined,
      orderBy: { name: "asc" },
      take: 200,
      select: { id: true, workspaceId: true, name: true, language: true, status: true, error: true },
    });
    return { ok: true as const, templates: rows };
  }

  @Post("workspaces/:id/connect")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.write")
  async connect(
    @Req() req: Request & { adminActor?: AdminActor },
    @Param("id") id: string,
    @Body() body: { wabaId?: string; phoneNumberId?: string; token?: string; label?: string },
  ) {
    const only = oneWorkspace(id);
    if (!only.ok) throw new BadRequestException({ ok: false, error: only.error });
    const status = await this.desk.connectManual(body ?? {}, only.id);
    const wabaId = typeof body?.wabaId === "string" ? body.wabaId.trim() : "";
    const phoneNumberId = typeof body?.phoneNumberId === "string" ? body.phoneNumberId.trim() : "";
    await this.audit.record({
      actorEmail: req.adminActor?.email ?? "",
      action: "whatsapp.manual_connect",
      workspaceId: only.id,
      meta: { wabaId, phoneNumberId },
    });
    return { ok: true as const, phoneNumberId: status.phoneNumberId, wabaId: status.wabaId };
  }

  @Post("workspaces/:id/templates/sync")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.write")
  async sync(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const only = oneWorkspace(id);
    if (!only.ok) throw new BadRequestException({ ok: false, error: only.error });
    const templates = await this.desk.syncTemplates(only.id);
    const count = Array.isArray(templates) ? templates.length : 0;
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "whatsapp.templates_sync", workspaceId: only.id, meta: { count } });
    return { ok: true as const, count };
  }

  @Post("workspaces/:id/templates/submit")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.write")
  async submit(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const only = oneWorkspace(id);
    if (!only.ok) throw new BadRequestException({ ok: false, error: only.error });
    const result = (await this.desk.submitTemplates(only.id)) as { templates?: unknown[]; failed?: unknown[] };
    const count = Array.isArray(result.templates) ? result.templates.length : 0;
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "whatsapp.templates_submit", workspaceId: only.id, meta: { count } });
    return { ok: true as const, count, failed: result.failed ?? [] };
  }
}
