import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Logger,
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
import { parseCloudWebhook, productMode } from "@awwal/core";
import { DeskService } from "./desk.service";
import { WhatsAppService } from "./whatsapp";

@Controller()
export class DeskController {
  private readonly log = new Logger(DeskController.name);

  constructor(
    private readonly desk: DeskService,
    private readonly whatsapp: WhatsAppService,
  ) {}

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
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    if (!this.whatsapp.signatureOk(raw, signature)) {
      res.status(401).send("Invalid signature");
      return;
    }
    res.status(200).json({ ok: true });
    for (const event of parseCloudWebhook(req.body)) {
      try {
        const workspaceId = await this.desk.workspaceForWebhook(event.phoneNumberId, slug);
        if (!workspaceId) continue;
        if (event.kind === "message") {
          await this.desk.ingest({
            phone: event.from,
            text: event.text,
            selectionId: event.selectionId,
            profileName: event.profileName,
            waMessageId: event.waMessageId,
            channel: "whatsapp",
            mediaId: event.mediaId,
            voice: event.voice,
            workspaceId,
          });
        } else if (event.kind === "echo") {
          await this.desk.ingestEcho(event, workspaceId);
        } else if (event.kind === "history") {
          await this.desk.ingestHistory(event, workspaceId);
        } else if (event.kind === "state_sync") {
          await this.desk.ingestStateSync(event, workspaceId);
        } else if (event.kind === "status") {
          await this.desk.applyStatus(event, workspaceId);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "error";
        this.log.warn(`Webhook event failed: ${message}`);
      }
    }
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

  @Post("conversations/:id/reply")
  reply(
    @Param("id") id: string,
    @Body() body: { body: string },
    @Headers("x-workspace-id") workspaceId?: string,
  ) {
    return this.desk.agentReply(id, body.body ?? "", workspaceId);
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
  session(@Headers("x-workspace-id") workspaceId?: string, @Headers("x-superadmin") superadmin?: string) {
    if (productMode() && !workspaceId?.trim()) throw new UnauthorizedException("Workspace required");
    return { workspaceId: workspaceId || "demo", superadmin: superadmin === "1" };
  }

  @Post("auth/login")
  async login(@Body() body: { email?: string; password?: string }) {
    const user = await this.desk.loginUser(body.email ?? "", body.password ?? "");
    if (!user) throw new UnauthorizedException("Wrong password");
    return user;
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
  createWorkspace(
    @Headers("x-superadmin") superadmin: string | undefined,
    @Body() body: { name: string; slug: string; brandName: string },
  ) {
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

  private assertSuperadmin(flag?: string) {
    if (flag !== "1") throw new ForbiddenException("Superadmin only");
  }
}

