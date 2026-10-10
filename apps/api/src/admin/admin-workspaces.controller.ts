import { BadRequestException, Body, ConflictException, Controller, Get, Header, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { parseCreateWorkspace, parseInvite } from "../admin-console";
import { AuditLog } from "../audit";
import { AuthService } from "../auth.service";
import { DeskService } from "../desk.service";
import { isUniqueViolation } from "../prisma-errors";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { filterWorkspaces } from "./workspaces";

@Controller("admin/workspaces")
@UseGuards(AdminSessionGuard)
export class AdminWorkspacesController {
  constructor(
    private readonly desk: DeskService,
    private readonly audit: AuditLog,
    private readonly auth: AuthService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @AdminPerm("workspace.read")
  async list(@Query("billingStatus") billingStatus?: string, @Query("q") q?: string) {
    const rows = await this.desk.listWorkspaces();
    return { ok: true as const, workspaces: filterWorkspaces(rows, { billingStatus, q }) };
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
