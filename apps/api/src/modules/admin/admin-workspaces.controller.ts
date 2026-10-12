import { BadRequestException, Body, ConflictException, Controller, Get, Header, NotFoundException, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { parseCreateWorkspace, parseInvite } from "./admin-console";
import { AuditLog } from "../common/audit";
import { AuthService } from "../auth/auth.service";
import { DeskService } from "../desk/desk.service";
import { isUniqueViolation } from "../common/prisma-errors";
import { PrismaService } from "../common/prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { failingChecks, isoWeekOf } from "@sabbaq/core";
import { presentWorkspaceContent, presentWorkspaceHistory, presentWorkspaceIdentity, presentWorkspacePeople } from "./workspace-detail";
import { adminCreditRow, extendTrial, invoicePlan, modePatch, resetOnboarding, resumePatch, suspendPatch, tokenReminderClear } from "./workspace-actions";
import { confirmSlug, noteBody, tagValue, workspaceExportZip } from "./workspace-delete";
import { filterWorkspaces } from "./workspaces";

@Controller("admin/workspaces")
@UseGuards(AdminSessionGuard)
export class AdminWorkspacesController {
  constructor(
    private readonly desk: DeskService,
    private readonly audit: AuditLog,
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  @Get("index")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.read")
  async list(@Query("billingStatus") billingStatus?: string, @Query("q") q?: string, @Query("deleted") deleted?: string) {
    const rows = await this.desk.listWorkspaces();
    return { ok: true as const, workspaces: filterWorkspaces(rows, { billingStatus, q, includeDeleted: deleted === "1" }) };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.read")
  async detail(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Query("sections") sections?: string) {
    const row = await this.prisma.workspace.findUnique({
      where: { id },
      select: {
        id: true,
        slug: true,
        name: true,
        brandName: true,
        timezone: true,
        plan: true,
        billingStatus: true,
        paidUntil: true,
        liveSince: true,
        tone: true,
        doNotSay: true,
        shadowMode: true,
        shadowForced: true,
        simulatorEnabled: true,
        founding: true,
        listingFeedStatus: true,
        listingFeedError: true,
        onboarding: { select: { currentStep: true, completed: true } },
      },
    });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    const [leads, meter, connections, templates, agents, members, sources, listingCounts, consentRows, cost, auditRows] = await Promise.all([
      this.prisma.conversation.count({ where: { workspaceId: id, isTest: false } }),
      this.desk.conversationUsage(id),
      this.prisma.whatsAppConnection.findMany({
        where: { workspaceId: id },
        select: {
          phoneNumberId: true,
          displayNumber: true,
          label: true,
          isPrimary: true,
          tokenExpiresAt: true,
          tokenIsValid: true,
          tokenInvalid: true,
          tokenCheckedAt: true,
        },
      }),
      this.prisma.whatsAppTemplate.findMany({ where: { workspaceId: id }, select: { name: true, language: true, status: true, error: true } }),
      this.prisma.agent.findMany({ where: { workspaceId: id }, select: { id: true, name: true, phone: true, active: true } }),
      this.prisma.membership.findMany({ where: { workspaceId: id }, select: { role: true, user: { select: { email: true } } } }),
      this.prisma.knowledgeSource.findMany({ where: { workspaceId: id }, select: { id: true, kind: true, status: true, title: true, error: true } }),
      this.prisma.listing.groupBy({ by: ["active"], where: { workspaceId: id }, _count: { _all: true } }),
      this.prisma.consentEvent.groupBy({ by: ["action"], where: { workspaceId: id }, _count: { _all: true } }),
      this.prisma.costEvent.aggregate({ where: { workspaceId: id }, _sum: { usd: true } }),
      this.prisma.auditEvent.findMany({
        where: { workspaceId: id },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, action: true, createdAt: true },
      }),
    ]);
    const total = listingCounts.reduce((sum, row) => sum + (typeof row._count === "number" ? row._count : row._count._all), 0);
    const activeRow = listingCounts.find((row) => row.active);
    const active = activeRow ? (typeof activeRow._count === "number" ? activeRow._count : activeRow._count._all) : 0;
    const countOf = (action: string) => {
      const match = consentRows.find((row) => row.action === action);
      if (!match) return 0;
      return typeof match._count === "number" ? match._count : match._count._all;
    };
    const wantReport = (sections ?? "").split(",").includes("reports");
    const report = wantReport ? await this.desk.weeklyReport(id) : undefined;
    return {
      ok: true as const,
      ...presentWorkspaceIdentity({
        id: row.id,
        slug: row.slug,
        name: row.name,
        brandName: row.brandName,
        timezone: row.timezone,
        plan: row.plan,
        billingStatus: row.billingStatus,
        paidUntil: row.paidUntil,
        currentStep: row.onboarding?.currentStep ?? null,
        completed: row.onboarding?.completed ?? [],
        leads,
        month: meter?.month ?? null,
        conversations: meter?.usage ?? null,
        conversationCap: meter?.cap ?? null,
      }),
      ...presentWorkspacePeople(
        {
          connections,
          templates,
          agents,
          members: members.map((member) => ({ email: member.user.email, role: member.role })),
        },
        req.adminActor?.role ?? "",
      ),
      ...presentWorkspaceContent({
        listings: { active, total },
        sources,
        persona: { tone: row.tone, doNotSay: row.doNotSay },
        flags: {
          shadowMode: row.shadowMode,
          shadowForced: row.shadowForced,
          simulatorEnabled: row.simulatorEnabled,
          founding: row.founding,
          liveSince: row.liveSince ? row.liveSince.toISOString() : null,
        },
        listingFeedStatus: row.listingFeedStatus,
        listingFeedError: row.listingFeedError,
      }),
      ...presentWorkspaceHistory(
        {
          consent: { granted: countOf("granted"), withdrawn: countOf("withdrawn") },
          costsUsd: cost._sum.usd ?? 0,
          audit: auditRows.map((event) => ({ id: event.id, action: event.action, createdAt: event.createdAt.toISOString() })),
          weekId: isoWeekOf(new Date(), row.timezone || "Asia/Dubai"),
          report,
        },
        sections,
      ),
    };
  }

  @Post("index")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.write")
  async create(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: unknown) {
    const parsed = parseCreateWorkspace(body);
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    try {
      const workspace = await this.desk.createWorkspace(parsed.value);
      const actor = req.adminActor?.email ?? "";
      await this.audit.record({
        actorEmail: actor,
        action: "workspace.create",
        workspaceId: workspace.id,
        targetId: workspace.id,
        meta: { slug: workspace.slug },
      });
      return { ok: true as const, workspace };
    } catch (error) {
      if (error instanceof ConflictException || isUniqueViolation(error, "slug")) {
        throw new ConflictException({ ok: false, error: "slug_taken" });
      }
      throw error;
    }
  }

  @Post(":id/invites")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.write")
  async invite(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: unknown) {
    const parsed = parseInvite(body);
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    const actor = req.adminActor?.email ?? "";
    const invite = await this.auth.invite({ email: parsed.value.email, role: "owner", workspaceId: parsed.value.workspaceId });
    await this.audit.record({
      actorEmail: actor,
      action: "invite.owner",
      workspaceId: parsed.value.workspaceId,
      targetId: parsed.value.workspaceId,
      meta: { emailed: invite.emailed },
    });
    return { ok: true as const, invited: true };
  }

  @Post(":id/founding")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.write")
  async setFounding(
    @Req() req: Request & { adminActor?: AdminActor },
    @Param("id") id: string,
    @Body() body: { founding?: boolean | string },
  ) {
    await this.workspaceRow(id);
    const founding = body?.founding === true || body?.founding === "true";
    const clear = body?.founding === false || body?.founding === "false";
    if (!founding && !clear) throw new BadRequestException({ ok: false, error: "founding" });
    await this.prisma.workspace.update({ where: { id }, data: { founding } });
    await this.audit.record({
      actorEmail: req.adminActor?.email ?? "",
      action: "workspace.founding",
      workspaceId: id,
      targetId: id,
      meta: { founding },
    });
    return { ok: true as const, founding };
  }

  @Post(":id/suspend")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.write")
  async suspend(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const row = await this.workspaceRow(id);
    await this.prisma.workspace.update({ where: { id }, data: suspendPatch() });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "workspace.suspend", workspaceId: id, targetId: id });
    return { ok: true as const, shadowForced: true, shadowMode: row.shadowMode };
  }

  @Post(":id/resume")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.write")
  async resume(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const row = await this.workspaceRow(id);
    await this.prisma.workspace.update({ where: { id }, data: resumePatch() });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "workspace.resume", workspaceId: id, targetId: id });
    return { ok: true as const, shadowForced: false, shadowMode: row.shadowMode };
  }

  @Post(":id/trial")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.write")
  async trial(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { days?: number }) {
    const row = await this.workspaceRow(id);
    const next = extendTrial({ billingStatus: row.billingStatus, trialEndsAt: row.trialEndsAt, days: Number(body?.days), now: new Date() });
    if (!next.ok) throw new BadRequestException({ ok: false, error: next.error });
    await this.prisma.workspace.update({ where: { id }, data: { trialEndsAt: next.trialEndsAt } });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "workspace.trial_extend", workspaceId: id, targetId: id, meta: { days: Number(body.days) } });
    return { ok: true as const, trialEndsAt: next.trialEndsAt.toISOString() };
  }

  @Post(":id/plan")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.write")
  async plan(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { plan?: string; paidUntil?: string }) {
    await this.workspaceRow(id);
    const next = invoicePlan(body?.plan ?? "", body?.paidUntil ?? "");
    if (!next.ok) throw new BadRequestException({ ok: false, error: next.error });
    await this.prisma.workspace.update({ where: { id }, data: next.data });
    await this.audit.record({
      actorEmail: req.adminActor?.email ?? "",
      action: "workspace.plan",
      workspaceId: id,
      targetId: id,
      meta: { plan: next.data.plan, paidUntil: next.data.paidUntil.toISOString() },
    });
    return { ok: true as const, plan: next.data.plan, billingStatus: "active" as const, paidUntil: next.data.paidUntil.toISOString(), llmMonthlyCapUsd: next.data.llmMonthlyCapUsd, paddle: false };
  }

  @Post(":id/mode")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.write")
  async mode(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { mode?: string }) {
    const row = await this.workspaceRow(id);
    const report = await this.desk.goLiveState(id);
    const missing = failingChecks(report, "live");
    const next = modePatch({ mode: body?.mode ?? "", billingStatus: row.billingStatus, liveSince: row.liveSince, now: new Date(), missing });
    if (!next.ok) throw new BadRequestException({ ok: false, error: next.error, ...(next.missing?.length ? { missing: next.missing } : {}) });
    await this.prisma.workspace.update({ where: { id }, data: next.data });
    await this.audit.record({
      actorEmail: req.adminActor?.email ?? "",
      action: next.data.shadowMode ? "workspace.shadow" : "workspace.live",
      workspaceId: id,
      targetId: id,
    });
    return { ok: true as const, shadowMode: next.data.shadowMode, shadowForced: next.data.shadowForced ?? row.shadowForced };
  }

  @Post(":id/credits")
  @Header("Cache-Control", "no-store")
  @AdminPerm("billing.write")
  async credits(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { amountUsd?: number; reason?: string }) {
    await this.workspaceRow(id);
    const next = adminCreditRow({
      workspaceId: id,
      amountUsd: Number(body?.amountUsd),
      reason: body?.reason ?? "",
      actorEmail: req.adminActor?.email ?? "",
    });
    if (!next.ok) throw new BadRequestException({ ok: false, error: next.error });
    await this.prisma.adminCredit.create({ data: next.data });
    await this.audit.record({
      actorEmail: req.adminActor?.email ?? "",
      action: "billing.credit",
      workspaceId: id,
      targetId: id,
      meta: { amountUsd: next.data.amountUsd },
    });
    return { ok: true as const, credited: true };
  }

  @Post(":id/onboarding/reset")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.write")
  async resetOnboardingStep(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { step?: string }) {
    await this.workspaceRow(id);
    const state = await this.prisma.onboardingState.findUnique({ where: { workspaceId: id }, select: { completed: true } });
    if (!state) throw new NotFoundException({ ok: false, error: "not_found" });
    const next = resetOnboarding(state.completed, body?.step ?? "");
    if (!next.ok) throw new BadRequestException({ ok: false, error: next.error });
    await this.prisma.onboardingState.update({ where: { workspaceId: id }, data: next.data });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "workspace.onboarding_reset", workspaceId: id, targetId: id, meta: { step: body?.step ?? "" } });
    return { ok: true as const, step: next.data.currentStep, completed: next.data.completed };
  }

  @Post(":id/templates/sync")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.write")
  async syncTemplates(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    await this.workspaceRow(id);
    const templates = await this.desk.syncTemplates(id);
    const count = Array.isArray(templates) ? templates.length : 0;
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "whatsapp.templates_sync", workspaceId: id, targetId: id, meta: { count } });
    return { ok: true as const, count };
  }

  @Post(":id/token-reminder/reset")
  @Header("Cache-Control", "no-store")
  @AdminPerm("whatsapp.write")
  async resetTokenReminder(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    await this.workspaceRow(id);
    await this.prisma.whatsAppConnection.updateMany({ where: { workspaceId: id }, data: tokenReminderClear() });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "whatsapp.token_reminder_reset", workspaceId: id, targetId: id });
    return { ok: true as const, tokenReminderStage: null };
  }

  @Post(":id/notes")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.write")
  async note(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { body?: string }) {
    await this.workspaceRow(id);
    const next = noteBody(body?.body ?? "");
    if (!next.ok) throw new BadRequestException({ ok: false, error: next.error });
    await this.prisma.adminNote.create({ data: { workspaceId: id, body: next.body, authorEmail: req.adminActor?.email ?? "" } });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "workspace.note", workspaceId: id, targetId: id });
    return { ok: true as const };
  }

  @Post(":id/tags")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.write")
  async tag(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { tag?: string }) {
    await this.workspaceRow(id);
    const next = tagValue(body?.tag ?? "");
    if (!next.ok) throw new BadRequestException({ ok: false, error: next.error });
    await this.prisma.workspaceTag.create({ data: { workspaceId: id, tag: next.tag } });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "workspace.tag", workspaceId: id, targetId: id, meta: { tag: next.tag } });
    return { ok: true as const, tag: next.tag };
  }

  @Post(":id/export")
  @Header("Cache-Control", "no-store")
  @AdminPerm("export.csv")
  async exportWorkspace(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const row = await this.workspaceRow(id);
    const zip = workspaceExportZip({ slug: row.slug, accessTokenEnc: "v2:secret" });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "workspace.export", workspaceId: id, targetId: id, meta: { resource: "workspace" } });
    return { ok: true as const, file: "workspace.zip", zip: zip.toString("base64") };
  }

  @Post(":id/delete")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.delete")
  async remove(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { confirmSlug?: string }) {
    const row = await this.workspaceRow(id);
    const next = confirmSlug(row.slug, body?.confirmSlug ?? "");
    if (!next.ok) throw new BadRequestException({ ok: false, error: next.error });
    await this.prisma.workspace.update({ where: { id }, data: next.data });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "workspace.delete", workspaceId: id, targetId: id });
    return { ok: true as const, deleted: true };
  }

  @Post(":id/delete/cancel")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.delete")
  async cancelDelete(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    await this.workspaceRow(id);
    await this.prisma.workspace.update({ where: { id }, data: { deletedAt: null } });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "workspace.delete_cancel", workspaceId: id, targetId: id });
    return { ok: true as const, deletedAt: null };
  }

  private async workspaceRow(id: string) {
    const row = await this.prisma.workspace.findUnique({
      where: { id },
      select: { id: true, slug: true, shadowMode: true, shadowForced: true, billingStatus: true, trialEndsAt: true, liveSince: true },
    });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    return row;
  }
}
