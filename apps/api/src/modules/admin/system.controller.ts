import { BadRequestException, Body, Controller, Get, Header, Inject, Optional, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { schedulerEnabled } from "@sabbaq/core";
import { AuditLog } from "../common/audit";
import { PrismaService } from "../common/prisma.service";
import { WebhookJobs } from "../whatsapp/webhook-jobs";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { buildHealth, versionCard, type CheckState } from "./system-health";
import { presentLimitKey, restoreStale } from "./system-queues";
import { presentEnv } from "./env-view";

@Controller("admin/system")
@UseGuards(AdminSessionGuard)
export class AdminSystemController {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly audit?: AuditLog,
    @Optional() @Inject(WebhookJobs) private readonly jobs?: WebhookJobs,
  ) {}

  @Get("health")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.read")
  async health() {
    const report = await buildHealth({
      site: probe("https://getsabbaq.com/en"),
      dashboard: probe(process.env.APP_ORIGIN ? `${process.env.APP_ORIGIN.replace(/\/$/, "")}/login` : ""),
      database: this.database(),
      env: process.env,
    });
    return { ok: true as const, ...report };
  }

  @Get("version")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.read")
  version() {
    return { ok: true as const, ...versionCard(process.env) };
  }

  @Get("env")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.read")
  env(@Req() req: Request & { adminActor?: AdminActor }) {
    return { ok: true as const, vars: presentEnv(process.env, req.adminActor?.role ?? "") };
  }

  @Get("queues")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.read")
  async queues() {
    const beat = this.prisma.schedulerHeartbeat ? await this.prisma.schedulerHeartbeat.findUnique({ where: { id: "scheduler" } }) : null;
    const backups = await this.prisma.backupAttestation.findMany({ orderBy: { ranAt: "desc" }, take: 20 });
    const now = new Date();
    return {
      ok: true as const,
      scheduler: schedulerEnabled(),
      beatAt: beat?.beatAt ?? null,
      backups: backups.map((row) => ({ ...row, stale: row.kind === "restore_test" && restoreStale(row.ranAt, now) })),
    };
  }

  @Post("jobs/:id/retry")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.write")
  async retry(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    await this.jobs?.retryJob(id);
    await this.audit?.record({ actorEmail: req.adminActor?.email ?? "", action: "system.job_retry", targetId: id, meta: { jobId: id } });
    return { ok: true as const, id };
  }

  @Get("limits")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.read")
  async limits(@Req() req: Request & { adminActor?: AdminActor }, @Query("raw") raw?: string) {
    const reveal = raw === "1" && req.adminActor?.role === "owner";
    if (reveal) {
      await this.prisma.piiAccessLog.create({
        data: { actorEmail: req.adminActor?.email ?? "", targetType: "limit", targetId: "raw", reason: "raw" },
      });
    }
    const rows = await this.prisma.rateLimitCounter.findMany({ orderBy: { count: "desc" }, take: 50 });
    return { ok: true as const, keys: rows.map((row) => ({ ...presentLimitKey(row.key, reveal), count: row.count })) };
  }

  @Post("backups")
  @Header("Cache-Control", "no-store")
  @AdminPerm("system.write")
  async attest(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: { kind?: string; note?: string; ranAt?: string }) {
    const kind = body.kind === "restore_test" ? "restore_test" : body.kind === "backup" ? "backup" : "";
    if (!kind) throw new BadRequestException({ ok: false, error: "kind" });
    const ranAt = new Date(body.ranAt ?? Date.now());
    if (Number.isNaN(ranAt.getTime())) throw new BadRequestException({ ok: false, error: "ranAt" });
    const actor = req.adminActor?.email ?? "";
    const row = await this.prisma.backupAttestation.create({
      data: { kind, ranAt, note: (body.note ?? "").trim().slice(0, 200), authorEmail: actor },
    });
    await this.audit?.record({ actorEmail: actor, action: "system.backup_attested", targetId: row.id, meta: { kind } });
    return { ok: true as const, id: row.id, stale: kind === "restore_test" && restoreStale(ranAt) };
  }

  private async database(): Promise<CheckState> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return "up";
    } catch {
      return "down";
    }
  }
}

async function probe(url: string): Promise<CheckState> {
  if (!url) return "skipped";
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000), redirect: "manual" });
    return response.status === 200 ? "up" : "down";
  } catch {
    return "down";
  }
}
