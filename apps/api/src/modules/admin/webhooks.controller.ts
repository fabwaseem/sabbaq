import { ConflictException, Controller, Get, Header, NotFoundException, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { PrismaService } from "../common/prisma.service";
import { WebhookInbox } from "../whatsapp/webhook-inbox";
import { WebhookJobs } from "../whatsapp/webhook-jobs";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { filterWebhookEvents, webhookRetryAllowed } from "./webhooks";

@Controller("admin/webhooks")
@UseGuards(AdminSessionGuard)
export class AdminWebhooksController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inbox: WebhookInbox,
    private readonly jobs: WebhookJobs,
    private readonly audit: AuditLog,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.read")
  async list(
    @Query("provider") provider?: string,
    @Query("status") status?: string,
    @Query("workspaceId") workspaceId?: string,
    @Query("q") q?: string,
    @Query("includeDone") includeDone?: string,
  ) {
    const rows = await this.prisma.webhookEvent.findMany({
      orderBy: { receivedAt: "desc" },
      take: 200,
      select: {
        id: true,
        provider: true,
        workspaceId: true,
        status: true,
        attempts: true,
        lastError: true,
        dedupeKey: true,
        lane: true,
        receivedAt: true,
        nextAttemptAt: true,
      },
    });
    const filtered = filterWebhookEvents(rows, { provider, status, workspaceId, q, includeDone: includeDone === "1" });
    if (!filtered.ok) return { ok: false as const, error: filtered.error };
    return { ok: true as const, events: filtered.events };
  }

  @Get(":id/payload")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.write")
  async payload(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const row = await this.prisma.webhookEvent.findUnique({ where: { id }, select: { id: true, payload: true, provider: true } });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    await this.prisma.piiAccessLog.create({
      data: {
        actorEmail: req.adminActor?.email ?? "",
        targetType: "webhook",
        targetId: id,
        reason: "payload",
      },
    });
    return { ok: true as const, provider: row.provider, payload: row.payload };
  }

  @Post(":id/retry")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.write")
  async retry(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const row = await this.prisma.webhookEvent.findUnique({ where: { id }, select: { id: true, status: true, provider: true } });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    const allowed = webhookRetryAllowed(row.status);
    if (!allowed.ok) throw new ConflictException({ ok: false, error: allowed.error });
    await this.inbox.retry(id);
    await this.jobs.enqueue([id]);
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "webhook.retry", targetId: id, meta: { provider: row.provider } });
    return { ok: true as const, id, status: "pending" as const, replay: row.provider === "paddle" };
  }
}
