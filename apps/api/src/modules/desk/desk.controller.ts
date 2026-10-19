import {
  BadRequestException,
  Body,
  ConflictException,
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
  HttpException,
} from "@nestjs/common";
import type { RawBodyRequest } from "@nestjs/common";
import type { Request, Response } from "express";
import { agentReplyCsv, parseCloudWebhook, productMode, resolveSessionSecret, weeklyReportCsv } from "@sabbaq/core";
import { isDraining } from "../common/drain-flag";
import { checkInboundSignature, InboundEmailService } from "../mail/inbound-email";
import {
  ACCOUNT_LIMITS,
  DPA_VERSION,
  TERMS_VERSION,
  accountError,
  accountLocale,
  normalizeEmail,
  parseNewWorkspace,
  parseSignup,
} from "../workspace/account";
import { AuditLog } from "../common/audit";
import { AuthService } from "../auth/auth.service";
import { DeskService } from "./desk.service";
import { clientIp, loginNeedsCaptcha, LoginRateLimiter } from "../auth/login-limit";
import {
  enforceLimits,
  MemoryFixedWindowStore,
  PUBLIC_LIMITS,
  RATE_LIMIT_STORE,
  TooManyRequestsException,
  take,
  type LimitCheck,
  type RateWindowStore,
} from "../common/rate-limit";
import { paddleConfig } from "../common/config";
import { configuredPaddlePriceIds, ignoredPaddleEvent, parsePaddleEvent, paddleWorkspaceHint, verifyPaddleSignature } from "../billing/paddle-webhook";
import { WhatsAppService } from "../whatsapp/whatsapp";
import { WebhookInbox } from "../whatsapp/webhook-inbox";
import { WebhookJobs } from "../whatsapp/webhook-jobs";
import { withWorkspace } from "../workspace/workspace-scope";
import { SIGNUP_ABUSE, SignupAbuse } from "../auth/signup-abuse";
import { signupOpen, signupUnavailable } from "../auth/signup-availability";
import { GOOGLE_AUTH, GoogleAuth } from "../auth/google-auth";

const AGENT_CSV_MAX_CHARS = 1_000_000;
const LISTING_CSV_MAX_CHARS = 5_000_000;

@Controller()
export class DeskController {
  private readonly log = new Logger(DeskController.name);

  private readonly loginLimits: LoginRateLimiter;
  private readonly rates: RateWindowStore;
  private readonly abuse: SignupAbuse;
  private readonly google: GoogleAuth;

  constructor(
    private readonly desk: DeskService,
    private readonly whatsapp: WhatsAppService,
    @Optional() private readonly auth?: AuthService,
    @Optional() limits?: LoginRateLimiter,
    @Optional() @Inject(RATE_LIMIT_STORE) rates?: RateWindowStore,
    @Optional() private readonly inbox?: WebhookInbox,
    @Optional() private readonly jobs?: WebhookJobs,
    @Optional() private readonly audit?: AuditLog,
    @Optional() @Inject(SIGNUP_ABUSE) abuse?: SignupAbuse,
    @Optional() @Inject(GOOGLE_AUTH) google?: GoogleAuth,
    @Optional() private readonly inboundEmail?: InboundEmailService,
  ) {
    this.abuse = abuse ?? SignupAbuse.fromEnv();
    this.google = google ?? GoogleAuth.fromEnv();
    this.rates = rates ?? new MemoryFixedWindowStore();
    this.loginLimits = limits ?? new LoginRateLimiter(undefined, undefined, rates);
  }

  @Get("health")
  health(@Res({ passthrough: true }) res: Response) {
    if (isDraining()) {
      res.setHeader("cache-control", "no-store");
      res.status(503);
      return { status: "draining" };
    }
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
      `webhook:ip:${clientIp(forwarded, req.ip, typeof req.header === "function" ? req.header("cf-connecting-ip") : undefined)}`,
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

  /** Paddle Billing notifications. Signature first: a bad one is a 401 and nothing is written. */
  @Post("webhooks/paddle")
  async paddleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers("paddle-signature") signature: string | undefined,
    @Res() res: Response,
  ) {
    const forwarded = typeof req.header === "function" ? req.header("x-forwarded-for") : undefined;
    const decision = await take(
      this.rates,
      `webhook:ip:${clientIp(forwarded, req.ip, typeof req.header === "function" ? req.header("cf-connecting-ip") : undefined)}`,
      PUBLIC_LIMITS.webhookIp,
      PUBLIC_LIMITS.webhookWindowMs,
    );
    if (!decision.allowed) {
      if (typeof res.setHeader === "function") res.setHeader("Retry-After", String(decision.retryAfterSeconds));
      res.status(429).json({ message: "Too many requests. Try again shortly." });
      return;
    }
    if (!verifyPaddleSignature(req.rawBody, signature, paddleConfig().webhookSecret)) {
      res.status(401).send("Invalid signature");
      return;
    }
    const event = parsePaddleEvent(req.body);
    if (!event) {
      this.log.warn("Paddle webhook with a valid signature did not parse as an event");
      res.status(400).json({ ok: false });
      return;
    }
    const ignored = ignoredPaddleEvent(event, configuredPaddlePriceIds());
    if (ignored) {
      this.log.debug(`Ignoring Paddle ${event.eventType} ${event.eventId}: ${ignored}`);
      res.status(200).json({ ok: true });
      return;
    }
    if (!this.inbox) {
      try {
        await this.desk.applyPaddleEvent(event);
        res.status(200).json({ ok: true });
      } catch (error) {
        this.log.warn(`Paddle ${event.eventType} ${event.eventId} failed: ${(error instanceof Error ? error.message : "error").slice(0, 200)}`);
        res.status(500).json({ ok: false });
      }
      return;
    }
    let ids: string[] = [];
    try {
      ids = await this.inbox.stagePaddle(event, paddleWorkspaceHint(req.body));
    } catch (error) {
      this.log.warn(`Paddle inbox insert failed: ${(error instanceof Error ? error.message : "error").slice(0, 200)}`);
      res.status(500).json({ ok: false });
      return;
    }
    res.status(200).json({ ok: true });
    if (!this.jobs) return;
    try {
      await this.jobs.enqueue(ids);
    } catch (error) {
      this.log.warn(`Paddle enqueue failed: ${(error instanceof Error ? error.message : "error").slice(0, 200)}`);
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
        phoneNumberId: event.phoneNumberId || undefined,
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
  async completeSignup(
    @Body() body: { code: string; phoneNumberId: string; wabaId: string; businessId?: string; label?: string },
    @Headers("x-workspace-id") workspaceId?: string,
    @Headers("x-desk-email") email?: string,
    @Headers("x-superadmin") superadmin?: string,
  ) {
    if (productMode() && superadmin !== "1") {
      const account = email?.trim() ? await this.authService().accountFor(email) : null;
      if (!account) throw new UnauthorizedException("Sign in required");
      if (!account.emailVerified) throw new ForbiddenException({ message: "Confirm your email first", code: "email_unverified" });
    }
    return this.desk.completeSignup(body ?? ({} as never), workspaceId);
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
    @Body() body: { token?: string; phoneNumberId?: string },
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    const phone = typeof body?.phoneNumberId === "string" ? body.phoneNumberId : undefined;
    return this.desk.setSystemUserToken(workspaceId, typeof body?.token === "string" ? body.token : "", phone);
  }

  @Post("whatsapp/test")
  testWhatsapp(@Body() body: { phoneNumberId?: unknown }, @Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.sendWhatsappTest(workspaceId, body ?? {});
  }

  @Post("whatsapp/disconnect")
  disconnectWhatsapp(@Headers("x-workspace-id") workspaceId?: string, @Query("phoneNumberId") phoneNumberId?: string) {
    return this.desk.disconnectWhatsapp(workspaceId, typeof phoneNumberId === "string" ? phoneNumberId : undefined);
  }

  @Post("webhooks/inbound-email")
  async inboundEmailWebhook(@Req() req: RawBodyRequest<Request>, @Res() res: Response) {
    const forwarded = typeof req.header === "function" ? req.header("x-forwarded-for") : undefined;
    const decision = await take(
      this.rates,
      `webhook:ip:${clientIp(forwarded, req.ip, typeof req.header === "function" ? req.header("cf-connecting-ip") : undefined)}`,
      PUBLIC_LIMITS.webhookIp,
      PUBLIC_LIMITS.webhookWindowMs,
    );
    if (!decision.allowed) {
      if (typeof res.setHeader === "function") res.setHeader("Retry-After", String(decision.retryAfterSeconds));
      res.status(429).json({ message: "Too many requests. Try again shortly." });
      return;
    }
    const raw = req.rawBody;
    const secret = process.env.INBOUND_EMAIL_SECRET?.trim() ?? "";
    const header = (name: string) => (typeof req.header === "function" ? req.header(name) : undefined);
    const verified = raw
      ? checkInboundSignature(raw, {
          sabbaq: header("x-sabbaq-signature"),
          envelopeTo: header("x-sabbaq-envelope-to"),
          envelopeFrom: header("x-sabbaq-envelope-from"),
          svixId: header("svix-id"),
          svixTimestamp: header("svix-timestamp"),
          svixSignature: header("svix-signature"),
        }, secret)
      : { ok: false as const };
    if (!raw || !verified.ok) {
      res.status(401).send("Invalid signature");
      return;
    }
    if (!this.inboundEmail) {
      res.status(404).json({ ok: false });
      return;
    }
    const result = await this.inboundEmail.accept(raw, header("content-type") ?? "", verified.envelope);
    res.status(result.status).json({ ok: result.status === 200 });
  }

  @Get("inbound-email")
  inboundEmailView(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.inboundEmailView(workspaceId);
  }

  @Post("inbound-email/rotate")
  rotateInboundEmail(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.rotateInboundEmail(workspaceId);
  }

  @Get("crm/deliveries")
  crmDeliveries(@Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.listCrmDeliveries(workspaceId);
  }

  @Post("crm/test")
  crmTest(@Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.sendCrmTest(workspaceId);
  }

  @Post("crm/deliveries/:id/resend")
  crmResend(@Param("id") id: string, @Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.resendCrmDelivery(workspaceId, id);
  }

  @Get("settings")
  settings(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.getSettings(workspaceId);
  }

  @Put("settings")
  updateSettings(
    @Body() body: Record<string, unknown>,
    @Headers("x-workspace-id") workspaceId?: string,
    @Headers("x-desk-email") email?: string,
  ) {
    return this.desk.updateSettings(body, workspaceId, email);
  }

  @Get("onboarding")
  onboarding(@Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.onboardingState(workspaceId);
  }

  @Get("onboarding/golive")
  goLive(@Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.goLiveState(workspaceId);
  }

  @Get("billing")
  billing(@Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.billingState(workspaceId);
  }

  @Post("billing/trial")
  startTrial(@Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.startTrial(workspaceId);
  }

  @Post("billing/portal")
  billingPortal(@Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.billingPortal(workspaceId);
  }

  @Post("billing/checkout")
  billingCheckout(
    @Body() body: { plan?: unknown; interval?: unknown },
    @Headers("x-workspace-id") workspaceId?: string,
    @Headers("x-desk-email") email?: string,
  ) {
    this.assertProduct();
    return this.desk.billingCheckout(workspaceId, { plan: body?.plan, interval: body?.interval }, email);
  }

  @Put("onboarding")
  setOnboardingStep(@Body() body: { currentStep?: unknown } | undefined, @Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.setOnboardingStep(workspaceId, body?.currentStep);
  }

  @Post("onboarding/:step/complete")
  completeOnboardingStep(@Param("step") step: string, @Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.completeOnboardingStep(workspaceId, step);
  }

  @Post("onboarding/:step/viewed")
  viewedOnboardingStep(@Param("step") step: string, @Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.viewedOnboardingStep(workspaceId, step);
  }

  /** Owner only: a skip changes what the assistant is allowed to answer. */
  @Post("onboarding/:step/skip")
  skipOnboardingStep(
    @Param("step") step: string,
    @Body() body: { confirm?: unknown } | undefined,
    @Headers("x-workspace-id") workspaceId?: string,
    @Headers("x-desk-role") role?: string,
    @Headers("x-superadmin") superadmin?: string,
  ) {
    this.assertProduct();
    if (superadmin !== "1" && role !== "owner") throw new ForbiddenException("Only the owner can skip a step");
    return this.desk.skipOnboardingStep(workspaceId, step, { confirm: body?.confirm === true });
  }

  @Get("agents")
  agents(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.listAgents(workspaceId);
  }

  @Post("agents/import")
  importAgents(
    @Body() body: { csv?: unknown; confirm?: boolean } | undefined,
    @Query("mode") mode: string,
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    const csv = typeof body?.csv === "string" ? body.csv : "";
    if (csv.length > AGENT_CSV_MAX_CHARS) {
      throw new BadRequestException({ code: "file_too_large", field: "csv", message: "The agent file is larger than 1 MB", limit: 1 });
    }
    return this.desk.importAgents(csv, {
      workspaceId,
      mode: mode === "apply" ? "apply" : "dry-run",
      confirm: body?.confirm === true,
    });
  }

  @Post("agents")
  createAgent(
    @Body()
    body: {
      name: string;
      phone: string;
      languages: Array<"en" | "ar">;
      areas: string[];
      isFallback?: boolean;
      active?: boolean;
      specialities?: unknown;
      gender?: string | null;
      brn?: string | null;
      maxOpenLeads?: number | null;
    },
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    if (!body || typeof body !== "object") throw new BadRequestException({ code: "invalid_name", field: "name", message: "Enter a name" });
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

  @Post("listings")
  createListing(@Body() body: Record<string, unknown> | undefined, @Headers("x-workspace-id") workspaceId?: string) {
    if (!body || typeof body !== "object") throw new BadRequestException({ code: "invalid_listing", field: null, message: "Send the listing as JSON" });
    return this.desk.createListing(body, workspaceId);
  }

  @Patch("listings/:id")
  updateListing(
    @Param("id") id: string,
    @Body() body: Record<string, unknown> | undefined,
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    if (!body || typeof body !== "object") throw new BadRequestException({ code: "invalid_listing", field: null, message: "Send the listing as JSON" });
    return this.desk.updateListing(id, body, workspaceId);
  }

  @Get("listings/feed")
  listingFeed(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.listingFeed(workspaceId);
  }

  @Put("listings/feed")
  setListingFeed(@Body() body: { url?: unknown } | undefined, @Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.setListingFeed(body?.url, workspaceId);
  }

  @Post("listings/feed/sync")
  syncListingFeed(@Headers("x-workspace-id") workspaceId?: string) {
    return this.desk.syncListingFeedNow(workspaceId);
  }

  @Get("knowledge")
  knowledgeSources(@Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.knowledgeSources(workspaceId);
  }

  @Post("knowledge/notes")
  createKnowledgeNote(@Body() body: { title?: unknown; text?: unknown } | undefined, @Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.createKnowledgeNote(workspaceId, body ?? {});
  }

  @Put("knowledge/notes/:id")
  updateKnowledgeNote(
    @Param("id") id: string,
    @Body() body: { title?: unknown; text?: unknown } | undefined,
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    this.assertProduct();
    return this.desk.updateKnowledgeNote(workspaceId, id, body ?? {});
  }

  /** Raw PDF or DOCX bytes as the body; the name travels in the query string. */
  @Post("knowledge/files")
  uploadKnowledgeFile(@Req() req: Request, @Query("name") name?: string, @Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.uploadKnowledgeFile(workspaceId, { buffer: req.body, name });
  }

  @Post("knowledge/website")
  saveKnowledgeWebsite(@Body() body: { url?: unknown } | undefined, @Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.saveKnowledgeWebsite(workspaceId, body ?? {});
  }

  @Post("knowledge/:id/confirm-plan")
  confirmKnowledgePlan(@Param("id") id: string, @Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.confirmKnowledgePlan(workspaceId, id);
  }

  @Post("knowledge/:id/retry")
  retryKnowledgeSource(@Param("id") id: string, @Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.retryKnowledgeSource(workspaceId, id);
  }

  @Delete("knowledge/:id")
  removeKnowledgeSource(@Param("id") id: string, @Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.removeKnowledgeSource(workspaceId, id);
  }

  @Post("listings/import")
  importListings(
    @Body() body: { csv: string },
    @Query("mode") mode: string,
    @Query("strategy") strategy: string,
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    const csv = typeof body?.csv === "string" ? body.csv : "";
    if (csv.length > LISTING_CSV_MAX_CHARS) {
      throw new BadRequestException({ code: "file_too_large", field: "csv", message: "The listing file is larger than 5 MB", limit: 5 });
    }
    return this.desk.importListings(csv, {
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

  @Get("reports/agents")
  async agentReplyReport(
    @Headers("x-workspace-id") workspaceId: string | undefined,
    @Query("from") from: string | undefined,
    @Query("to") to: string | undefined,
    @Query("source") source: string | undefined,
    @Query("format") format: string | undefined,
    @Headers("accept") accept: string | undefined,
    @Res() res: Response,
  ) {
    const report = await this.desk.agentReplyReport(workspaceId, { from, to, source });
    const csv = format === "csv" || (accept ?? "").includes("text/csv");
    if (csv) {
      res.setHeader("content-type", "text/csv; charset=utf-8");
      res.setHeader("content-disposition", 'attachment; filename="agent-reply.csv"');
      res.send(agentReplyCsv(report));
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

  @Post("playground/turn")
  playgroundTurn(@Body() body: { text?: unknown; state?: unknown } | undefined, @Headers("x-workspace-id") workspaceId?: string) {
    this.assertProduct();
    return this.desk.playgroundTurn(workspaceId, body ?? {});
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
    @Headers("x-desk-impersonating") impersonating?: string,
  ) {
    const admin = superadmin === "1";
    const viewing = productMode() && admin && impersonating === "1";
    if (productMode() && !workspaceId?.trim()) {
      // A verified signup with no workspace yet. The dashboard sends them to create one.
      if (!admin) {
        if (!email?.trim()) throw new UnauthorizedException("Sign in required");
        return { ...sessionBody("", false, role, email), needsWorkspace: true };
      }
      return sessionBody("", true, role, email);
    }
    return sessionBody(workspaceId || "demo", admin, role, email, viewing);
  }

  @Get("session/workspaces")
  sessionWorkspaces(@Headers("x-desk-email") email?: string, @Headers("x-superadmin") superadmin?: string) {
    this.assertProduct();
    if (superadmin === "1") return [];
    if (!email?.trim()) throw new UnauthorizedException("Sign in required");
    return this.authService().workspacesFor(email);
  }

  /** Returns claims for the target workspace; the dashboard re-signs the cookie. */
  @Post("session/workspace")
  switchWorkspace(
    @Body() body: { workspaceId?: unknown },
    @Headers("x-desk-email") email?: string,
    @Headers("x-superadmin") superadmin?: string,
    @Headers("x-desk-impersonating") impersonating?: string,
  ) {
    this.assertProduct();
    if (superadmin === "1" || impersonating === "1") throw new ForbiddenException("Superadmins open workspaces from the admin app");
    if (!email?.trim()) throw new UnauthorizedException("Sign in required");
    const workspaceId = typeof body?.workspaceId === "string" ? body.workspaceId.trim() : "";
    if (!workspaceId || workspaceId.length > 64) throw new BadRequestException("Choose a workspace");
    return this.authService().switchWorkspace({ email, workspaceId });
  }

  /** Redeems the admin app's one-time code. The dashboard sets a 15-minute cookie from the claims. */
  @Post("auth/impersonate")
  async impersonate(
    @Body() body: { code?: string },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    await this.rejectWhenLimited(res, [
      {
        key: `impersonate:ip:${clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"))}`,
        limit: PUBLIC_LIMITS.impersonateIp,
        windowMs: PUBLIC_LIMITS.authWindowMs,
      },
    ]);
    return this.authService().redeemImpersonation(typeof body?.code === "string" ? body.code : "");
  }

  /** Ends an impersonation: audit row, then sessionVersion bump so the cookie dies everywhere. */
  @Post("auth/impersonate/exit")
  async exitImpersonation(
    @Headers("x-desk-email") email?: string,
    @Headers("x-workspace-id") workspaceId?: string,
    @Headers("x-desk-impersonating") impersonating?: string,
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
  ) {
    this.assertProduct();
    if (!email?.trim()) throw new UnauthorizedException("Sign in required");
    if (impersonating === "1" && this.audit) {
      await this.audit.record({
        actorEmail: email,
        action: "impersonate.exit",
        workspaceId: workspaceId?.trim() || null,
        targetId: workspaceId?.trim() || null,
        ip: clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip")),
      });
    }
    return this.authService().revoke(email);
  }

  @Post("auth/login")
  async login(
    @Body() body: { email?: string; password?: string; turnstileToken?: unknown },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const email = (body.email ?? "").trim().toLowerCase();
    const ip = clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"));
    try {
      await this.loginLimits.assertWithin(ip, email);
    } catch (error) {
      if (error instanceof TooManyRequestsException) res?.setHeader("Retry-After", String(error.retryAfterSeconds));
      throw error;
    }
    // Turnstile stays off the happy path. After LOGIN_CAPTCHA_AFTER failures for this
    // IP or email, the next attempt must carry a login token. A missing token is not
    // counted as another failure, so solving the check does not burn the lockout.
    const prior = await this.loginLimits.failures(ip, email);
    if (this.abuse.enabled && loginNeedsCaptcha(prior)) {
      if (!(await this.abuse.verify(turnstileToken(body), "login", ip))) {
        throw new UnauthorizedException({
          message: "Confirm you are human, then try again.",
          code: "captcha_required",
        });
      }
    }
    const user = await this.desk.loginUser(email, body.password ?? "");
    if (!user) {
      await this.loginLimits.record(ip, email);
      const after = await this.loginLimits.failures(ip, email);
      if (this.abuse.enabled && loginNeedsCaptcha(after)) {
        throw new UnauthorizedException({ message: "Wrong password", captchaRequired: true });
      }
      throw new UnauthorizedException("Wrong password");
    }
    const { emailVerified, ...session } = user as typeof user & { emailVerified?: boolean };
    // Only reachable with the right password, so it does not reveal the account.
    if (emailVerified === false) {
      throw new UnauthorizedException({ message: "Confirm your email first", code: "email_unverified" });
    }
    return session;
  }

  /** Demo-mode shared password. The dashboard calls this before checking the password. */
  @Post("auth/demo-attempt")
  async demoAttempt(
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const ip = clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"));
    await this.rejectWhenLimited(res, [
      { key: `demo-password:ip:${ip}`, limit: PUBLIC_LIMITS.demoPasswordIp, windowMs: PUBLIC_LIMITS.authWindowMs },
    ]);
    return { ok: true };
  }

  @Post("auth/forgot")
  async forgot(
    @Body() body: { email?: string; turnstileToken?: unknown },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    const email = (body.email ?? "").trim().toLowerCase();
    const ip = clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"));
    const checks: LimitCheck[] = [
      { key: `forgot:ip:${ip}`, limit: PUBLIC_LIMITS.forgotIp, windowMs: PUBLIC_LIMITS.authWindowMs },
    ];
    if (email.includes("@")) {
      checks.push({ key: `forgot:email:${email}`, limit: PUBLIC_LIMITS.forgotEmail, windowMs: PUBLIC_LIMITS.authWindowMs });
    }
    await this.rejectWhenLimited(res, checks);
    // Pilot users reset passwords today; an unset secret must not lock them out.
    if (this.abuse.enabled) await this.abuse.assertHuman(turnstileToken(body), "forgot", ip);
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
        key: `reset:ip:${clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"))}`,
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
        key: `accept:ip:${clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"))}`,
        limit: PUBLIC_LIMITS.acceptIp,
        windowMs: PUBLIC_LIMITS.authWindowMs,
      },
    ]);
    return this.authService().acceptInvite({ token: body.token ?? "", password: body.password ?? "" });
  }

  /** Creates an unverified login and mails a verify link. Never says whether the email exists. */
  @Post("auth/signup")
  async signup(
    @Body() body: unknown,
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    const saved = await this.desk.platformSettings();
    if (!signupOpen(process.env, { open: saved["signup.open"] })) throw signupUnavailable();
    const input = parseSignup(body);
    const ip = clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"));
    await this.rejectWhenLimited(res, [
      { key: `signup:ip:${ip}`, limit: PUBLIC_LIMITS.signupIp, windowMs: PUBLIC_LIMITS.authWindowMs },
      { key: `signup:email:${input.email}`, limit: PUBLIC_LIMITS.signupEmail, windowMs: PUBLIC_LIMITS.authWindowMs },
    ]);
    if (!(saved["signup.captcha"] === "off" && process.env.NODE_ENV !== "production")) {
      await this.abuse.assertHuman(turnstileToken(body), "signup", ip);
    }
    if (this.abuse.blockedEmail(input.email, { allowlist: saved["signup.allowlist"], denylist: saved["signup.denylist"] })) return { ok: true as const };
    return this.authService().signup(input);
  }

  /** Returns session claims; the dashboard signs the cookie. */
  @Post("auth/verify")
  async verifyEmail(
    @Body() body: { token?: unknown },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    await this.rejectWhenLimited(res, [
      { key: `verify:ip:${clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"))}`, limit: PUBLIC_LIMITS.verifyIp, windowMs: PUBLIC_LIMITS.authWindowMs },
    ]);
    return this.authService().verifyEmail(typeof body?.token === "string" ? body.token : "");
  }

  @Post("auth/verify/resend")
  async resendVerify(
    @Body() body: { email?: unknown; locale?: unknown; turnstileToken?: unknown },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    const email = normalizeEmail(body?.email);
    const ip = clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"));
    const checks: LimitCheck[] = [
      { key: `verify-resend:ip:${ip}`, limit: PUBLIC_LIMITS.forgotIp, windowMs: PUBLIC_LIMITS.authWindowMs },
    ];
    if (email.includes("@")) {
      checks.push({ key: `verify-resend:email:${email}`, limit: PUBLIC_LIMITS.forgotEmail, windowMs: PUBLIC_LIMITS.authWindowMs });
    }
    await this.rejectWhenLimited(res, checks);
    await this.abuse.assertHuman(turnstileToken(body), "resend", ip);
    if (this.abuse.deniedEmail(email)) return { ok: true as const };
    return this.authService().resendVerify({ email, locale: accountLocale(body?.locale) });
  }

  /** Same shape and limits as forgot-password. Always `{ ok: true }`. */
  @Post("auth/magic")
  async requestMagic(
    @Body() body: { email?: unknown; locale?: unknown; turnstileToken?: unknown },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    const email = normalizeEmail(body?.email);
    const ip = clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"));
    const checks: LimitCheck[] = [
      { key: `magic:ip:${ip}`, limit: PUBLIC_LIMITS.magicIp, windowMs: PUBLIC_LIMITS.authWindowMs },
    ];
    if (email.includes("@")) {
      checks.push({ key: `magic:email:${email}`, limit: PUBLIC_LIMITS.magicEmail, windowMs: PUBLIC_LIMITS.authWindowMs });
    }
    await this.rejectWhenLimited(res, checks);
    await this.abuse.assertHuman(turnstileToken(body), "magic", ip);
    if (this.abuse.deniedEmail(email)) return { ok: true as const };
    return this.authService().requestMagic({ email, locale: accountLocale(body?.locale) });
  }

  /** Returns Google's consent URL and the signed state the dashboard keeps in a cookie. */
  @Post("auth/google/start")
  async startGoogle(
    @Body() body: { turnstileToken?: unknown; invite?: unknown },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    if (!this.google.enabled) throw new NotFoundException();
    const ip = clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"));
    await this.rejectWhenLimited(res, [
      { key: `google:ip:${ip}`, limit: PUBLIC_LIMITS.magicIp, windowMs: PUBLIC_LIMITS.authWindowMs },
    ]);
    // Google does not render or wait on Turnstile. The IP limit above is the gate.
    const invite = typeof body?.invite === "string" ? body.invite : "";
    return this.google.start(invite ? { invite } : undefined);
  }

  /** Returns session claims; the dashboard signs the cookie. */
  @Post("auth/google/callback")
  async finishGoogle(
    @Body() body: { code?: unknown; state?: unknown; stateBlob?: unknown; termsAccepted?: unknown },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    if (!this.google.enabled) throw new NotFoundException();
    await this.rejectWhenLimited(res, [
      { key: `google-callback:ip:${clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"))}`, limit: PUBLIC_LIMITS.verifyIp, windowMs: PUBLIC_LIMITS.authWindowMs },
    ]);
    try {
      const identity = await this.google.finish({ code: body?.code, state: body?.state, stateBlob: body?.stateBlob });
      if (this.abuse.deniedEmail(identity.email)) throw accountError("google_failed", "Use a work email address");
      return await this.authService().googleSignIn(
        { sub: identity.sub, email: identity.email, emailVerified: identity.emailVerified },
        { termsAccepted: body?.termsAccepted === true, invite: identity.invite },
      );
    } catch (error) {
      // One line per refusal so a failed Google sign-in can be diagnosed. No email or token is logged.
      const response = error instanceof HttpException ? error.getResponse() : null;
      const detail = response && typeof response === "object" ? (response as { code?: unknown; message?: unknown }) : {};
      this.log.warn(`Google callback refused: ${String(detail.code ?? "error")} (${String(detail.message ?? (error instanceof Error ? error.message : "")).slice(0, 120)})`);
      throw error;
    }
  }

  /** Returns session claims; the dashboard signs the cookie. */
  @Post("auth/magic/accept")
  async acceptMagic(
    @Body() body: { token?: unknown },
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.assertProduct();
    await this.rejectWhenLimited(res, [
      { key: `magic-accept:ip:${clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip"))}`, limit: PUBLIC_LIMITS.verifyIp, windowMs: PUBLIC_LIMITS.authWindowMs },
    ]);
    return this.authService().acceptMagic(typeof body?.token === "string" ? body.token : "");
  }

  /** Self-serve create. Verified email only; the creator becomes owner and the session moves there. */
  @Post("workspaces")
  async createOwnWorkspace(
    @Body() body: unknown,
    @Headers("x-desk-email") email?: string,
    @Headers("x-superadmin") superadmin?: string,
    @Headers("x-forwarded-for") forwarded?: string,
    @Req() req?: Request,
  ) {
    this.assertProduct();
    if (!email?.trim()) throw new UnauthorizedException("Sign in required");
    if (superadmin === "1") throw new ForbiddenException("Create workspaces from the admin app");
    const input = parseNewWorkspace(body);
    const account = await this.authService().accountFor(email);
    if (!account) throw new UnauthorizedException("Sign in required");
    if (account.superadmin) throw new ForbiddenException("Create workspaces from the admin app");
    if (!account.emailVerified) throw new ForbiddenException({ message: "Confirm your email first", code: "email_unverified" });
    if (account.ownedWorkspaces >= ACCOUNT_LIMITS.ownedWorkspaces) {
      throw new ForbiddenException({ message: "You already own the most workspaces a trial allows", code: "workspace_limit" });
    }
    const acceptedAt = new Date();
    let workspace: { id: string; slug: string; name: string; brandName: string };
    try {
      workspace = await this.desk.createWorkspace(input, {
        userId: account.id,
        termsVersion: TERMS_VERSION,
        dpaVersion: DPA_VERSION,
        acceptedAt,
      });
    } catch (error) {
      if (error instanceof ConflictException) throw new ConflictException({ message: "That address is taken", code: "slug_taken" });
      throw error;
    }
    if (this.audit) {
      try {
        await this.audit.record({
          actorEmail: account.email,
          action: "legal.accept",
          workspaceId: workspace.id,
          targetId: account.id,
          ip: clientIp(forwarded, req?.ip, req?.header?.("cf-connecting-ip")),
          meta: { termsVersion: TERMS_VERSION, dpaVersion: DPA_VERSION },
        });
      } catch (error) {
        // The workspace row already carries the stamps. A lost audit row must not strand the owner.
        this.log.error(`legal.accept audit failed for workspace ${workspace.id}: ${error instanceof Error ? error.message : "error"}`);
      }
    }
    const session = await this.authService().openWorkspace({ userId: account.id, workspaceId: workspace.id });
    this.desk.sendLifecycleMail(workspace.id, "welcome");
    return {
      workspace: { id: workspace.id, slug: workspace.slug, brandName: workspace.brandName || workspace.name },
      session,
    };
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

  /** Managers (shown as Admin) or agents. Owners are not invited from here. */
  @Post("users/invite")
  async inviteManager(
    @Headers("x-workspace-id") workspaceId: string | undefined,
    @Body() body: { email?: string; role?: unknown; phone?: unknown; name?: unknown },
  ) {
    this.assertProduct();
    const role = body?.role === undefined || body.role === "manager" ? "manager" : body.role === "agent" ? "agent" : null;
    if (!role) throw new BadRequestException("Choose Admin or Agent");
    const id = requiredWorkspace(workspaceId);
    const phone = typeof body?.phone === "string" ? body.phone.trim() : "";
    if (role === "agent" && phone) {
      await this.desk.ensureHandoffAgent(id, {
        email: body?.email ?? "",
        phone,
        name: typeof body?.name === "string" ? body.name : undefined,
      });
    }
    return this.authService().invite({ email: body?.email ?? "", role, workspaceId: id });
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

  // Demo mode only. Product workspace admin lives in AdminConsoleController behind ADMIN_API_KEY.
  @Get("admin/workspaces")
  workspaces(@Headers("x-superadmin") superadmin?: string) {
    this.assertDemo();
    this.assertSuperadmin(superadmin);
    return this.desk.listWorkspaces();
  }

  @Post("admin/users")
  createOwner(
    @Headers("x-superadmin") superadmin: string | undefined,
    @Body() body: { email?: string; password?: string; workspaceId?: string },
  ) {
    this.assertDemo();
    this.assertSuperadmin(superadmin);
    return this.desk.createOwner({
      email: body.email ?? "",
      password: body.password ?? "",
      workspaceId: body.workspaceId ?? "",
    });
  }

  @Post("admin/workspaces")
  createWorkspace(
    @Headers("x-superadmin") superadmin: string | undefined,
    @Body() body: { name: string; slug: string; brandName: string },
  ) {
    this.assertDemo();
    this.assertSuperadmin(superadmin);
    return this.desk.createWorkspace(body);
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
    this.assertDemo();
    this.assertSuperadmin(superadmin);
    if (!this.inbox) throw new NotFoundException();
    return this.inbox.list();
  }

  @Post("admin/superadmin/webhook-events/:id/retry")
  async retryDeadLetter(@Headers("x-superadmin") superadmin: string | undefined, @Param("id") id: string) {
    this.assertDemo();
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

  private assertDemo() {
    if (productMode()) throw new NotFoundException();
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

function turnstileToken(body: unknown): unknown {
  return body && typeof body === "object" ? (body as { turnstileToken?: unknown }).turnstileToken : undefined;
}

function sessionBody(workspaceId: string, superadmin: boolean, role?: string, email?: string, impersonating = false) {
  return {
    workspaceId,
    superadmin,
    ...(role ? { role } : {}),
    ...(email ? { email } : {}),
    ...(impersonating ? { impersonating: true } : {}),
  };
}

