import { BadRequestException, Body, ConflictException, Controller, Get, Header, NotFoundException, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { parseCreateWorkspace, parseInvite } from "../admin-console";
import { AuditLog } from "../audit";
import { AuthService } from "../auth.service";
import { DeskService } from "../desk.service";
import { isUniqueViolation } from "../prisma-errors";
import { PrismaService } from "../prisma.service";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { presentWorkspaceIdentity } from "./workspace-detail";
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

  @Get()
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.read")
  async list(@Query("billingStatus") billingStatus?: string, @Query("q") q?: string) {
    const rows = await this.desk.listWorkspaces();
    return { ok: true as const, workspaces: filterWorkspaces(rows, { billingStatus, q }) };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.read")
  async detail(@Param("id") id: string) {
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
        onboarding: { select: { currentStep: true, completed: true } },
      },
    });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    const leads = await this.prisma.conversation.count({ where: { workspaceId: id, isTest: false } });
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
        currentStep: row.onboarding?.currentStep ?? null,
        completed: row.onboarding?.completed ?? [],
        leads,
      }),
    };
  }

  @Post()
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
}
