import { BadRequestException, Body, ConflictException, Controller, Get, Header, Inject, Optional, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { agentReplyCsv, normalizeReportRecipients, weeklyReportMail } from "@sabbaq/core";
import type { Request, Response } from "express";
import { AuditLog } from "../common/audit";
import { DeskService } from "../desk/desk.service";
import { deliverAuthMail, mailLocale, type OutboundMail } from "../mail/mailer";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { channelCounts, cohortTable, funnelCounts, leakTable, sendTooSoon } from "./reports";

type Mailer = (message: OutboundMail) => Promise<unknown>;

/** A mailer that reports `emailed: false` did not send. Stubs that return nothing still count. */
function countedAsSent(result: unknown): boolean {
  if (result != null && typeof result === "object" && "emailed" in result) return (result as { emailed: unknown }).emailed !== false;
  return true;
}

@Controller("admin/reports")
@UseGuards(AdminSessionGuard)
export class AdminReportsController {
  private readonly mailer: Mailer;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(DeskService) private readonly desk?: DeskService,
    @Optional() private readonly audit?: AuditLog,
    @Optional() mail?: Mailer,
  ) {
    this.mailer = mail ?? deliverAuthMail;
  }

  @Get("cohort")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  async cohort() {
    const workspaces = await this.prisma.workspace.findMany({ select: { id: true, createdAt: true } });
    const days = await this.prisma.workspaceDay.findMany({ select: { workspaceId: true, day: true, leads: true } });
    return { ok: true as const, rows: cohortTable(workspaces, days) };
  }

  @Get("funnel")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  async funnel() {
    const rows = await this.prisma.workspace.findMany({ select: { billingStatus: true } });
    return { ok: true as const, ...funnelCounts(rows) };
  }

  @Get("channels")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  async channels() {
    const rows = await this.prisma.conversation.findMany({ select: { channel: true } });
    return { ok: true as const, rows: channelCounts(rows) };
  }

  @Get("leak")
  @Header("Cache-Control", "no-store")
  @AdminPerm("support.read")
  async leak() {
    const days = await this.prisma.workspaceDay.findMany({ select: { workspaceId: true, leads: true, leaked: true } });
    const totals = new Map<string, { leads: number; leaked: number }>();
    for (const day of days) {
      const row = totals.get(day.workspaceId) ?? { leads: 0, leaked: 0 };
      row.leads += day.leads;
      row.leaked += day.leaked;
      totals.set(day.workspaceId, row);
    }
    const names = await this.prisma.workspace.findMany({ select: { id: true, name: true } });
    const byId = new Map(names.map((row) => [row.id, row.name]));
    const rows = [...totals.entries()].map(([workspaceId, row]) => ({ workspaceId, name: byId.get(workspaceId) ?? workspaceId, ...row }));
    return { ok: true as const, rows: leakTable(rows) };
  }

  @Get("weekly")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  async weekly(@Query("workspaceId") workspaceId?: string, @Query("week") week?: string) {
    if (!workspaceId?.trim()) throw new BadRequestException({ ok: false, error: "workspace" });
    const report = await this.desk?.weeklyReport(workspaceId.trim(), week);
    return { ok: true as const, report };
  }

  @Get("agents")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.read")
  async agents(
    @Query("workspaceId") workspaceId?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("source") source?: string,
    @Query("format") format?: string,
    @Res() res?: Response,
  ) {
    if (!workspaceId?.trim()) throw new BadRequestException({ ok: false, error: "workspace" });
    const report = await this.desk?.agentReplyReport(workspaceId.trim(), { from, to, source });
    if (format === "csv") {
      if (!report) throw new BadRequestException({ ok: false, error: "workspace" });
      res?.setHeader("content-type", "text/csv; charset=utf-8");
      res?.setHeader("content-disposition", 'attachment; filename="agent-reply.csv"');
      res?.setHeader("cache-control", "no-store");
      if (res) {
        res.send(agentReplyCsv(report));
        return;
      }
    }
    const body = { ok: true as const, report };
    if (res && format !== "csv") {
      res.setHeader("cache-control", "no-store");
      res.json(body);
      return;
    }
    return body;
  }

  @Post("weekly/send")
  @Header("Cache-Control", "no-store")
  @AdminPerm("sales.write")
  async send(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: { workspaceId?: string; week?: string }) {
    const workspaceId = body.workspaceId?.trim() ?? "";
    if (!workspaceId) throw new BadRequestException({ ok: false, error: "workspace" });
    const last = await this.prisma.reportSend.findFirst({ where: { workspaceId }, orderBy: { createdAt: "desc" } });
    if (sendTooSoon(last?.createdAt ?? null)) throw new ConflictException({ ok: false, error: "recent" });
    const report = await this.desk?.weeklyReport(workspaceId, body.week);
    const week = body.week?.trim() || "current";
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { reportRecipients: true, mailLocale: true } });
    const recipients = normalizeReportRecipients(workspace?.reportRecipients).map((row) => row.contact).filter((contact) => contact.includes("@"));
    const mail = weeklyReportMail(report, mailLocale(workspace?.mailLocale));
    let delivered = 0;
    for (const to of recipients) {
      const result = await this.mailer({ to, subject: mail.subject, text: mail.text });
      if (countedAsSent(result)) delivered += 1;
    }
    if (recipients.length > 0 && delivered === 0) return { ok: true as const, sent: 0, report };
    const actor = req.adminActor?.email ?? "";
    await this.prisma.reportSend.create({ data: { workspaceId, week, actorEmail: actor } });
    await this.audit?.record({ actorEmail: actor, action: "report.send", targetId: workspaceId, meta: { week } });
    return { ok: true as const, sent: delivered, report };
  }
}
