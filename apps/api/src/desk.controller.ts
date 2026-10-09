import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Logger,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import type { RawBodyRequest } from "@nestjs/common";
import type { Request, Response } from "express";
import { parseCloudWebhook, productMode, resolveSessionSecret, weeklyReportCsv } from "@sabbaq/core";
import { AuthService } from "./auth.service";
import { DeskService } from "./desk.service";
import { clientIp, LoginRateLimiter } from "./login-limit";
import {
  enforceLimits,
  MemoryFixedWindowStore,
  PUBLIC_LIMITS,
  RATE_LIMIT_STORE,
  TooManyRequestsException,
  take,
  type LimitCheck,
  type RateWindowStore,
} from "./rate-limit";
import { WhatsAppService } from "./whatsapp";
import { WebhookInbox } from "./webhook-inbox";
import { WebhookJobs } from "./webhook-jobs";
import { withWorkspace } from "./workspace-scope";

@Controller()
export class DeskController {
  private readonly log = new Logger(DeskController.name);

  private readonly loginLimits: LoginRateLimiter;
  private readonly rates: RateWindowStore;

  constructor(
    private readonly desk: DeskService,
    private readonly whatsapp: WhatsAppService,
    @Optional() private readonly auth?: AuthService,
    @Optional() limits?: LoginRateLimiter,
    @Optional() @Inject(RATE_LIMIT_STORE) rates?: RateWindowStore,
    @Optional() private readonly inbox?: WebhookInbox,
    @Optional() private readonly jobs?: WebhookJobs,
  ) {
    this.rates = rates ?? new MemoryFixedWindowStore();
    this.loginLimits = limits ?? new LoginRateLimiter(undefined, undefined, rates);
  }

  @Get("health")
  health() {
    return this.desk.health();
  }

  @Get("webhooks/whatsapp/:slug")
  verifyWebhookForWorkspace(
    @Query("hub.mode") mode: string,
    @Query("hub.verify_token") token: string,
    @Query("hub.challenge") challenge: string,
    @Res() res: Response,
  ) {
    this.verifyWebhook(mode, token, challenge, res);
  }

  @Get("webhooks/whatsapp")
  verifyWebhook(
    @Query("hub.mode") mode: string,
    @Query("hub.verify_token") token: string,
    @Query("hub.challenge") challenge: string,
    @Res() res: Response,
  ) {
    if (this.whatsapp.verify(mode, token)) {
      res.status(200).send(challenge);
      return;
    }
    res.status(403).send("Verification failed");
  }

  @Post("webhooks/whatsapp")
  inboundWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers("x-hub-signature-256") signature: string,
    @Res() res: Response,
  ) {
    return this.receiveWebhook(req, signature, res);
  }

  @Post("webhooks/whatsapp/:slug")
  inboundWebhookForWorkspace(
    @Req() req: RawBodyRequest<Request>,
    @Headers("x-hub-signature-256") signature: string,
    @Param("slug") slug: string,
    @Res() res: Response,
  ) {
    return this.receiveWebhook(req, signature, res, slug);
  }

  private async receiveWebhook(
    req: RawBodyRequest<Request>,
    signature: string,
    res: Response,
    slug?: string,
  ) {
    const forwarded = typeof req.header === "function" ? req.header("x-forwarded-for") : undefined;
    const decision = await take(
      this.rates,
      `webhook:ip:${clientIp(forwarded, req.ip)}`,
      PUBLIC_LIMITS.webhookIp,
      PUBLIC_LIMITS.webhookWindowMs,
    );
    if (!decision.allowed) {
      if (typeof res.setHeader === "function") res.setHeader("Retry-After", String(decision.retryAfterSeconds));
      res.status(429).json({ message: "Too many requests. Try again shortly." });
      return;
    }
    // Meta signs the raw request bytes. A re-serialized body is not that payload.
    const raw = req.rawBody;
    if (!raw || !this.whatsapp.signatureOk(raw, signature)) {
      res.status(401).send("Invalid signature");
      return;
    }
    if (this.inbox) {
      await this.acceptDurableWebhook(req.body, slug, res);
      return;
    }
    res.status(200).json({ ok: true });
    for (const event of parseCloudWebhook(req.body)) {
      try {
        const workspaceId = await this.desk.workspaceForWebhook(event.phoneNumberId, slug, event.wabaId);
        if (!workspaceId) continue;
        await withWorkspace(workspaceId, async () => await this.applyWebhookEvent(event, workspaceId));
      } catch (error) {
        const message = error instanceof Error ? error.message : "error";
        this.log.warn(`Webhook event failed: ${message}`);
      }
    }
  }

  /** Insert, then 200, then enqueue. A failed insert is a 500 so Meta retries. */
  private async acceptDurableWebhook(body: unknown, slug: string | undefined, res: Response) {
    let ids: string[] = [];
    try {
      ids = await this.inbox!.stage(body, slug);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Webhook inbox insert failed: ${message.slice(0, 200)}`);
      res.status(500).json({ ok: false });
      return;
    }
    res.status(200).json({ ok: true });
    if (!this.jobs) return;
    try {
      await this.jobs.enqueue(ids);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Webhook enqueue failed: ${message.slice(0, 200)}`);
    }
  }

  private async applyWebhookEvent(
    event: ReturnType<typeof parseCloudWebhook>[number],
    workspaceId: string,
  ) {
    if (event.kind === "message") {
      await this.desk.ingest({
        phone: event.from,
        text: event.text,
        selectionId: event.selectionId,
        buttonPayload: event.buttonPayload,
        profileName: event.profileName,
        waMessageId: event.waMessageId,
        channel: "whatsapp",
        mediaId: event.mediaId,
        voice: event.voice,
        workspaceId,
      });
      return;
    }
    if (event.kind === "echo") {
      await this.desk.ingestEcho(event, workspaceId);
      return;
    }
    if (event.kind === "history") {
      await this.desk.ingestHistory(event, workspaceId);
      return;
    }
    if (event.kind === "state_sync") {
      await this.desk.ingestStateSync(event, workspaceId);
      return;
    }
    if (event.kind === "status") await this.desk.applyStatus(event, workspaceId);
  }

  @Get("whatsapp/signup")
  signupConfig() {
    return this.desk.signupConfig();
  }

  @Get("whatsapp/connection")
  connection(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.connectionStatus(workspaceId);
  }

  @Post("whatsapp/signup")
  completeSignup(
    @Body() body: { code: string; phoneNumberId: string; wabaId: string; businessId?: string },
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.completeSignup(body, workspaceId);
  }

  @Get("whatsapp/templates")
  templates(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.listTemplates(workspaceId);
  }

  @Post("whatsapp/templates/sync")
  syncTemplates(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.syncTemplates(workspaceId);
  }

  @Post("whatsapp/templates/submit")
  submitTemplates(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.submitTemplates(workspaceId);
  }

  @Post("whatsapp/system-token")
  systemToken(
    @Body() body: { token?: string },
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.setSystemUserToken(workspaceId, body.token ?? "");
  }

  @Post("whatsapp/disconnect")
  disconnectWhatsapp(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.disconnectWhatsapp(workspaceId);
  }

  @Get("settings")
  settings(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.getSettings(workspaceId);
  }

  @Put("settings")
  updateSettings(@Body() body: Record<string, unknown>, @Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.updateSettings(body, workspaceId);
  }

  @Get("agents")
  agents(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.listAgents(workspaceId);
  }

  @Post("agents/import")
  importAgents(
    @Body() body: { csv: string; confirm?: boolean },
    @Query("mode") mode: string,
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.importAgents(body.csv ?? "", {
      workspaceId,
      mode: mode === "apply" ? "apply" : "dry-run",
      confirm: body.confirm === true,
    });
  }

  @Post("agents")
  createAgent(
    @Body() body: { name: string; phone: string; languages: Array<"en" | "ar">; areas: string[] },
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.createAgent(body, workspaceId);
  }

  @Patch("agents/:id")
  updateAgent(
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.updateAgent(id, body, workspaceId);
  }

  @Delete("agents/:id")
  deleteAgent(@Param("id") id: string, @Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.deleteAgent(id, workspaceId);
  }

  @Get("listings")
  listings(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.listListings(workspaceId);
  }

  @Get("listings/template")
  listingTemplate(@Res() res: Response) {
    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", 'attachment; filename="listings-template.csv"');
    res.send(this.desk.listingTemplate());
  }

  @Post("listings/import-url")
  importListingsFromUrl(
    @Body() body: { url?: string },
    @Query("mode") mode: string,
    @Query("strategy") strategy: string,
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.importListingsFromUrl(body.url ?? "", {
      workspaceId,
      mode: mode === "apply" ? "apply" : "dry-run",
      strategy: strategy === "upsert" ? "upsert" : "replace",
    });
  }

  @Post("listings/import")
  importListings(
    @Body() body: { csv: string },
    @Query("mode") mode: string,
    @Query("strategy") strategy: string,
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.importListings(body.csv ?? "", {
      workspaceId,
      mode: mode === "apply" ? "apply" : "dry-run",
      strategy: strategy === "upsert" ? "upsert" : "replace",
    });
  }

  @Get("conversations")
  conversations(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.listConversations(workspaceId);
  }

  @Get("conversations/:id")
  conversation(@Param("id") id: string, @Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.getConversation(id, workspaceId);
  }

  @Post("conversations/:id/approve")
  approve(
    @Param("id") id: string,
    @Body() body: { messageId: string; body?: string },
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.approve(id, body.messageId, body.body, workspaceId);
  }

  @Post("conversations/:id/agent")
  agentAction(
    @Param("id") id: string,
    @Body() body: { action: "ack" | "confirm" | "decline" },
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.agentAction(id, body.action, workspaceId);
  }

  @Post("conversations/:id/handoff")
  handoff(
    @Param("id") id: string,
    @Body() body: { action?: "take" | "return" },
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.setHumanHandoff(id, body.action === "return" ? "return" : "take", workspaceId);
  }

  @Post("conversations/:id/reply")
  reply(
    @Param("id") id: string,
    @Body() body: { body: string },
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.agentReply(id, body.body ?? "", workspaceId);
  }

  @Get("viewings/today")
  todaysViewings(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.todaysViewings(workspaceId);
  }

  @Get("leads/export")
  async exportLeads(
    @Headers("x-workspace-id") workspaceId: string | undefined,
    @Query("from") from: string | undefined,
    @Query("to") to: string | undefined,
    @Query("status") status: string | undefined,
    @Query("agent") agent: string | undefined,
    @Res() res: Response,
  ) {
    const exported = await this.desk.exportLeads(workspaceId, { from, to, status, agent });
    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", 'attachment; filename="leads.csv"');
    if (exported.truncated) res.setHeader("X-Export-Truncated", "true");
    res.send(exported.csv);
  }

  @Get("consent/export")
  async exportConsent(@Headers("x-workspace-id") workspaceId: string | undefined, @Res() res: Response) {
    const exported = await this.desk.exportConsent(workspaceId);
    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", 'attachment; filename="consent.csv"');
    if (exported.truncated) res.setHeader("X-Export-Truncated", "true");
    res.send(exported.csv);
  }

  @Get("metrics/export")
  async exportMetrics(
    @Headers("x-workspace-id") workspaceId: string | undefined,
    @Query("from") from: string | undefined,
    @Query("to") to: string | undefined,
    @Query("phase") phase: string | undefined,
    @Query("channel") channel: string | undefined,
    @Res() res: Response,
  ) {
    const csv = await this.desk.metricsCsv(workspaceId, { from, to, phase, channel });
    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", 'attachment; filename="lead-leak-report.csv"');
    res.send(csv);
  }

  @Get("costs")
  costs(@Headers("x-workspace-id") workspaceId: string | undefined, @Query("month") month?: string) {
    return this.desk.costs(workspaceId, month);
  }

  @Get("reports/weekly")
  async weeklyReport(
    @Headers("x-workspace-id") workspaceId: string | undefined,
    @Query("week") week: string | undefined,
    @Query("format") format: string | undefined,
    @Headers("accept") accept: string | undefined,
    @Res() res: Response,
  ) {
    const report = await this.desk.weeklyReport(workspaceId, week);
    const csv = format === "csv" || (accept ?? "").includes("text/csv");
    if (csv) {
      res.setHeader("content-type", "text/csv; charset=utf-8");
      res.setHeader("content-disposition", `attachment; filename="weekly-${report.week}.csv"`);
      res.send(weeklyReportCsv(report));
      return;
    }
    res.json(report);
  }

  @Get("metrics")
  metrics(
    @Headers("x-workspace-id") workspaceId: string | undefined,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("phase") phase?: string,
    @Query("channel") channel?: string,
  ) {
    return this.desk.metrics(workspaceId, { from, to, phase, channel });
  }

  @Post("simulator/inbound")
  simulatorInbound(
    @Headers("x-workspace-id") workspaceId: string | undefined,
    @Body()
    body: {
      from: string;
      text?: string;
      selectionId?: string;
      voice?: boolean;
      transcript?: string;
      audioBase64?: string;
      mimeType?: string;
    },
  ) {
    return this.desk.ingest({
      phone: body.from,
      text: body.text ?? "",
      selectionId: body.selectionId,
      channel: "simulator",
      workspaceId,
      voice: body.voice,
      transcriptHint: body.transcript,
      audioBase64: body.audioBase64,
      mimeType: body.mimeType,
    });
  }

  @Get("simulator/thread")
  thread(@Query("phone") phone: string, @Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.simulatorThread(phone || "+971551000001", workspaceId);
  }

  @Get("session")
  session(
    @Headers("x-workspace-id") workspaceId?: string,
    @Headers("x-superadmin") superadmin?: string,
    @Headers("x-desk-role") role?: string,
    @Headers("x-desk-email") email?: string,
  ) {
    const admin = superadmin === "1";
    if (productMode() && !workspaceId?.trim()) {
      if (!admin) throw new UnauthorizedException("Workspace required");
      return sessionBody("", true, role, email);
    }
    return sessionBody(workspaceId || "demo", admin, role, email);
  }

  @Post("auth/login")
  async login(
    @Body() body: { email?: string; password?: string },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const email = (body.email ?? "").trim().toLowerCase();
    const ip = clientIp(forwarded, req?.ip);
    try {
      await this.loginLimits.assertWithin(ip, email);
    } catch (error) {
      if (error instanceof TooManyRequestsException) res?.setHeader("Retry-After", String(error.retryAfterSeconds));
      throw error;
    }
    const user = await this.desk.loginUser(email, body.password ?? "");
    if (!user) {
      await this.loginLimits.record(ip, email);
      throw new UnauthorizedException("Wrong password");
    }
    return user;
  }

  /** Demo-mode shared password. The dashboard calls this before checking the password. */
  @Post("auth/demo-attempt")
  async demoAttempt(
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const ip = clientIp(forwarded, req?.ip);
    await this.rejectWhenLimited(res, [
      { key: `demo-password:ip:${ip}`, limit: PUBLIC_LIMITS.demoPasswordIp, windowMs: PUBLIC_LIMITS.authWindowMs },
    ]);
    return { ok: true };
  }

  @Post("auth/forgot")
  async forgot(
    @Body() body: { email?: string },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    const email = (body.email ?? "").trim().toLowerCase();
    const ip = clientIp(forwarded, req?.ip);
    const checks: LimitCheck[] = [
      { key: `forgot:ip:${ip}`, limit: PUBLIC_LIMITS.forgotIp, windowMs: PUBLIC_LIMITS.authWindowMs },
    ];
    if (email.includes("@")) {
      checks.push({ key: `forgot:email:${email}`, limit: PUBLIC_LIMITS.forgotEmail, windowMs: PUBLIC_LIMITS.authWindowMs });
    }
    await this.rejectWhenLimited(res, checks);
    return this.authService().requestReset(body.email ?? "");
  }

  @Post("auth/reset")
  async resetPassword(
    @Body() body: { token?: string; password?: string },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    await this.rejectWhenLimited(res, [
      {
        key: `reset:ip:${clientIp(forwarded, req?.ip)}`,
        limit: PUBLIC_LIMITS.resetIp,
        windowMs: PUBLIC_LIMITS.authWindowMs,
      },
    ]);
    return this.authService().resetPassword({ token: body.token ?? "", password: body.password ?? "" });
  }

  @Post("auth/accept")
  async acceptInvite(
    @Body() body: { token?: string; password?: string },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    await this.rejectWhenLimited(res, [
      {
        key: `accept:ip:${clientIp(forwarded, req?.ip)}`,
        limit: PUBLIC_LIMITS.acceptIp,
        windowMs: PUBLIC_LIMITS.authWindowMs,
      },
    ]);
    return this.authService().acceptInvite({ token: body.token ?? "", password: body.password ?? "" });
  }

  @Post("auth/logout")
  logout(@Headers("x-desk-session") token?: string) {
    this.assertProduct();
    return this.authService().logoutSession(token, resolveSessionSecret(process.env));
  }

  @Post("auth/revoke")
  revoke(@Headers("x-desk-email") email?: string) {
    this.assertProduct();
    if (!email?.trim()) throw new UnauthorizedException("Sign in required");
    return this.authService().revoke(email);
  }

  @Get("users")
  users(@Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.authService().listUsers(requiredWorkspace(workspaceId));
  }

  @Post("users/invite")
  inviteManager(@Headers("x-workspace-id") workspaceId: string | undefined, @Body() body: { email?: string }) {
    this.assertProduct();
    return this.authService().invite({ email: body.email ?? "", role: "manager", workspaceId: requiredWorkspace(workspaceId) });
  }

  @Post("users/:id/reset")
  resetLink(@Headers("x-workspace-id") workspaceId: string | undefined, @Param("id") id: string) {
    this.assertProduct();
    return this.authService().resetLinkForUser({ userId: id, workspaceId: requiredWorkspace(workspaceId) });
  }

  @Delete("users/:id")
  removeUser(
    @Headers("x-workspace-id") workspaceId: string | undefined,
    @Headers("x-desk-email") email: string | undefined,
    @Param("id") id: string,
  ) {
    this.assertProduct();
    return this.authService().removeUser({
      userId: id,
      workspaceId: requiredWorkspace(workspaceId),
      actorEmail: email ?? "",
    });
  }

  @Get("admin/workspaces")
  workspaces(@Headers("x-superadmin") superadmin?: string) {
    this.assertSuperadmin(superadmin);
    return this.desk.listWorkspaces();
  }

  @Post("admin/users")
  createOwner(
    @Headers("x-superadmin") superadmin: string | undefined,
    @Body() body: { email?: string; password?: string; workspaceId?: string },
  ) {
    this.assertSuperadmin(superadmin);
    return this.desk.createOwner({
      email: body.email ?? "",
      password: body.password ?? "",
      workspaceId: body.workspaceId ?? "",
    });
  }

  @Post("admin/workspaces")
  async createWorkspace(
    @Headers("x-superadmin") superadmin: string | undefined,
    @Body() body: { name: string; slug: string; brandName: string; ownerEmail?: string },
  ) {
    this.assertSuperadmin(superadmin);
    const ownerEmail = body.ownerEmail?.trim().toLowerCase() ?? "";
    if (productMode() && ownerEmail && !ownerEmail.includes("@")) throw new BadRequestException("Enter an email address");
    const workspace = await this.desk.createWorkspace(body);
    if (!productMode() || !ownerEmail) return workspace;
    const invite = await this.authService().invite({ email: ownerEmail, role: "owner", workspaceId: workspace.id });
    return { ...workspace, invite };
  }

  @Post("admin/invites")
  inviteOwner(
    @Headers("x-superadmin") superadmin: string | undefined,
    @Body() body: { email?: string; workspaceId?: string },
  ) {
    this.assertSuperadmin(superadmin);
    this.assertProduct();
    return this.authService().invite({
      email: body.email ?? "",
      role: "owner",
      workspaceId: body.workspaceId?.trim() ?? "",
    });
  }

  @Post("admin/reset")
  reset(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.resetDemo(workspaceId);
  }

  @Post("admin/sla-check")
  sla() {
    return this.desk.runSlaCheck();
  }

  @Get("admin/superadmin/webhook-events")
  deadLetters(@Headers("x-superadmin") superadmin?: string) {
    this.assertSuperadmin(superadmin);
    if (!this.inbox) throw new NotFoundException();
    return this.inbox.list();
  }

  @Post("admin/superadmin/webhook-events/:id/retry")
  async retryDeadLetter(@Headers("x-superadmin") superadmin: string | undefined, @Param("id") id: string) {
    this.assertSuperadmin(superadmin);
    if (!this.inbox || !this.jobs) throw new NotFoundException();
    const eventId = await this.inbox.retry(id);
    await this.jobs.enqueue([eventId]);
    return { id: eventId, status: "pending" as const };
  }

  private async rejectWhenLimited(res: Response | undefined, checks: LimitCheck[]): Promise<void> {
    const decision = await enforceLimits(this.rates, checks);
    if (decision.allowed) return;
    res?.setHeader("Retry-After", String(decision.retryAfterSeconds));
    throw new TooManyRequestsException("Too many requests. Try again shortly.", decision.retryAfterSeconds);
  }

  private assertSuperadmin(flag?: string) {
    if (flag !== "1") throw new ForbiddenException("Superadmin only");
  }

  private assertProduct() {
    if (!productMode()) throw new NotFoundException();
  }

  private authService(): AuthService {
    if (!this.auth) throw new NotFoundException();
    return this.auth;
  }
}

function requiredWorkspace(workspaceId?: string | null): string {
  const key = workspaceId?.trim() ?? "";
  if (!key) throw new UnauthorizedException("Workspace required");
  return key;
}

function sessionBody(workspaceId: string, superadmin: boolean, role?: string, email?: string) {
  return {
    workspaceId,
    superadmin,
    ...(role ? { role } : {}),
    ...(email ? { email } : {}),
  };
}

