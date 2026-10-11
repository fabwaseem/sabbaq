import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpException,
  Logger,
  NotFoundException,
  Optional,
  Param,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { productMode } from "@sabbaq/core";
import { AdminApiKeyGuard, assertAdminCaller } from "./admin-demo.controller";
import { headerValue, parseActor } from "./admin-demo";
import {
  isWebhookEventId,
  operatorIp,
  parseCreateWorkspace,
  parseGuaranteeQuery,
  parseImpersonate,
  parseInvite,
  parseRefund,
} from "./admin-console";
import { appOrigin } from "../mail/mailer";
import { AuditLog } from "../common/audit";
import { AuthService } from "../auth/auth.service";
import { DeskService } from "../desk/desk.service";
import { PrismaService } from "../common/prisma.service";
import { WebhookInbox } from "../whatsapp/webhook-inbox";
import { WebhookJobs } from "../whatsapp/webhook-jobs";
import { withSystemScope } from "../workspace/workspace-scope";

/**
 * Superadmin jobs for admin.getsabbaq.com. ADMIN_API_KEY proves the call came from the
 * admin server; x-admin-actor is the Cloudflare Access email and is stored on every mutation.
 */
@Controller("admin/console")
@UseGuards(AdminApiKeyGuard)
export class AdminConsoleController {
  private readonly log = new Logger(AdminConsoleController.name);

  constructor(
    private readonly desk: DeskService,
    private readonly audit: AuditLog,
    private readonly prisma: PrismaService,
    @Optional() private readonly auth?: AuthService,
    @Optional() private readonly inbox?: WebhookInbox,
    @Optional() private readonly jobs?: WebhookJobs,
  ) {}

  @Get("workspaces")
  @Header("Cache-Control", "no-store")
  async workspaces(@Req() req: Request) {
    this.actor(req);
    return { ok: true as const, workspaces: await this.desk.listWorkspaces() };
  }

  @Post("workspaces")
  @Header("Cache-Control", "no-store")
  async createWorkspace(@Req() req: Request, @Body() body: unknown) {
    const actor = this.actor(req);
    const parsed = parseCreateWorkspace(body);
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    const input = parsed.value;
    const invites = Boolean(input.ownerEmail) && productMode();
    if (invites && (await this.emailHasLogin(input.ownerEmail!))) {
      throw new BadRequestException({ ok: false, errors: { ownerEmail: "taken" } });
    }

    const workspace = await this.desk.createWorkspace(input);
    await this.audit.record({
      actorEmail: actor,
      action: "workspace.create",
      workspaceId: workspace.id,
      targetId: workspace.id,
      ip: operatorIp(req),
      meta: { slug: workspace.slug, ownerInvited: invites },
    });

    let invite: { emailed: boolean; link?: string } | null = null;
    let inviteError: string | null = null;
    if (invites) {
      try {
        invite = await this.inviteOwner(actor, workspace.id, input.ownerEmail!, req);
      } catch (error) {
        inviteError = error instanceof HttpException ? error.message : "Invite failed";
        this.log.warn(`Owner invite failed after workspace ${workspace.id} was created: ${inviteError}`);
      }
    }
    return {
      ok: true as const,
      workspace: {
        id: workspace.id,
        slug: workspace.slug,
        name: workspace.name,
        brandName: workspace.brandName,
        shadowMode: workspace.shadowMode,
        timezone: workspace.timezone,
      },
      invite,
      inviteError,
      ...(input.ownerEmail && !productMode() ? { inviteSkipped: "demo_mode" as const } : {}),
    };
  }

  @Post("invites")
  @Header("Cache-Control", "no-store")
  async invite(@Req() req: Request, @Body() body: unknown) {
    const actor = this.actor(req);
    if (!productMode()) throw new NotFoundException({ ok: false, error: "product_mode_off" });
    const parsed = parseInvite(body);
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    const invite = await this.inviteOwner(actor, parsed.value.workspaceId, parsed.value.email, req);
    return { ok: true as const, invite };
  }

  /** The 2-minute single-use code is returned only after the audit row is stored. It is never logged. */
  @Post("impersonate")
  @Header("Cache-Control", "no-store")
  async impersonate(@Req() req: Request, @Body() body: unknown) {
    const actor = this.actor(req);
    if (!productMode()) throw new NotFoundException({ ok: false, error: "product_mode_off" });
    const workspaceId = parseImpersonate(body);
    if (!workspaceId.ok) throw new BadRequestException({ ok: false, errors: workspaceId.errors });
    const minted = await this.authService().mintImpersonation({ actorEmail: actor, workspaceId: workspaceId.value });
    await this.audit.record({
      actorEmail: actor,
      action: "impersonate.start",
      workspaceId: minted.workspace.id,
      targetId: minted.workspace.id,
      ip: operatorIp(req),
      meta: { slug: minted.workspace.slug, viewOnly: true },
    });
    const url = new URL("/enter", `${appOrigin()}/`);
    url.searchParams.set("code", minted.code);
    return {
      ok: true as const,
      url: url.toString(),
      expiresAt: minted.expiresAt.toISOString(),
      workspace: minted.workspace,
    };
  }

  @Get("webhook-events")
  @Header("Cache-Control", "no-store")
  async webhookEvents(@Req() req: Request) {
    this.actor(req);
    if (!this.inbox) throw new ServiceUnavailableException({ ok: false, error: "inbox_unavailable" });
    const { events } = await this.inbox.list();
    return { ok: true as const, events };
  }

  @Post("webhook-events/:id/retry")
  @Header("Cache-Control", "no-store")
  async retryWebhookEvent(@Req() req: Request, @Param("id") id: string) {
    const actor = this.actor(req);
    if (!isWebhookEventId(id)) throw new BadRequestException({ ok: false, errors: { id: "invalid" } });
    if (!this.inbox || !this.jobs) throw new ServiceUnavailableException({ ok: false, error: "inbox_unavailable" });
    const eventId = await this.inbox.retry(id);
    await this.audit.record({ actorEmail: actor, action: "webhook.retry", targetId: eventId, ip: operatorIp(req) });
    await this.jobs.enqueue([eventId]);
    return { ok: true as const, id: eventId, status: "pending" as const };
  }

  /** First-month guarantee inputs for one workspace and month. Read-only. */
  @Get("guarantee")
  @Header("Cache-Control", "no-store")
  async guarantee(@Req() req: Request, @Query("workspaceId") workspaceId?: string, @Query("month") month?: string) {
    this.actor(req);
    const parsed = parseGuaranteeQuery({ workspaceId, month });
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    return { ok: true as const, report: await this.desk.guarantee.guaranteeReport(parsed.value.workspaceId, parsed.value.month) };
  }

  @Get("refunds")
  @Header("Cache-Control", "no-store")
  async refunds(@Req() req: Request) {
    this.actor(req);
    return { ok: true as const, refunds: await this.desk.guarantee.guaranteeRefunds() };
  }

  /** The refund itself is made by hand in Paddle. This only records the adjustment id. */
  @Post("refunds")
  @Header("Cache-Control", "no-store")
  async recordRefund(@Req() req: Request, @Body() body: unknown) {
    const actor = this.actor(req);
    const parsed = parseRefund(body);
    if (!parsed.ok) throw new BadRequestException({ ok: false, errors: parsed.errors });
    const refund = await this.desk.guarantee.recordGuaranteeRefund(parsed.value, actor, operatorIp(req), this.audit);
    return { ok: true as const, refund };
  }

  private async inviteOwner(actor: string, workspaceId: string, email: string, req: Request) {
    const invite = await this.authService().invite({ email, role: "owner", workspaceId });
    await this.audit.record({
      actorEmail: actor,
      action: "invite.owner",
      workspaceId,
      targetId: workspaceId,
      ip: operatorIp(req),
      meta: { invitee: email, emailed: invite.emailed },
    });
    return invite;
  }

  private async emailHasLogin(email: string): Promise<boolean> {
    const user = await withSystemScope(async () => await this.prisma.user.findUnique({ where: { email }, select: { id: true } }));
    return Boolean(user);
  }

  private actor(req: Request): string {
    assertAdminCaller(req);
    const actor = parseActor(headerValue(req, "x-admin-actor"));
    if (!actor.ok) throw new BadRequestException({ ok: false, errors: actor.errors });
    return actor.email.toLowerCase();
  }

  private authService(): AuthService {
    if (!this.auth) throw new ServiceUnavailableException({ ok: false, error: "auth_unavailable" });
    return this.auth;
  }
}
