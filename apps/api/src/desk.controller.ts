import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { RawBodyRequest } from "@nestjs/common";
import type { Request, Response } from "express";
import { DeskService, normalizePhone } from "./desk.service";
import { WhatsAppService } from "./whatsapp";

@Controller()
export class DeskController {
  constructor(
    private readonly desk: DeskService,
    private readonly whatsapp: WhatsAppService,
  ) {}

  @Get("health")
  health() {
    return this.desk.health();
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
  async inboundWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers("x-hub-signature-256") signature: string,
    @Res() res: Response,
  ) {
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    if (!this.whatsapp.signatureOk(raw, signature)) {
      res.status(401).send("Invalid signature");
      return;
    }
    res.status(200).json({ ok: true });
    const body = req.body as WaPayload;
    const messages = body.entry?.flatMap((entry) => entry.changes ?? []) ?? [];
    for (const change of messages) {
      const value = change.value;
      const name = value?.contacts?.[0]?.profile?.name;
      for (const message of value?.messages ?? []) {
        const from = message.from ? normalizePhone(message.from) : "";
        if (!from) continue;
        const selection =
          message.interactive?.button_reply?.id ?? message.interactive?.list_reply?.id ?? null;
        const title =
          message.interactive?.button_reply?.title ?? message.interactive?.list_reply?.title ?? "";
        const text = message.text?.body ?? title ?? "";
        await this.desk.ingest({
          phone: from,
          text,
          selectionId: selection,
          profileName: name,
          waMessageId: message.id,
          channel: "whatsapp",
          mediaId: message.audio?.id ?? message.voice?.id,
          voice: Boolean(message.audio?.id || message.voice?.id || message.type === "audio"),
        });
      }
    }
  }

  @Get("settings")
  settings() {
    return this.desk.getSettings();
  }

  @Put("settings")
  updateSettings(@Body() body: Record<string, unknown>) {
    return this.desk.updateSettings(body);
  }

  @Get("agents")
  agents() {
    return this.desk.listAgents();
  }

  @Post("agents")
  createAgent(@Body() body: { name: string; phone: string; languages: Array<"en" | "ar">; areas: string[] }) {
    return this.desk.createAgent(body);
  }

  @Patch("agents/:id")
  updateAgent(@Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.desk.updateAgent(id, body);
  }

  @Delete("agents/:id")
  deleteAgent(@Param("id") id: string) {
    return this.desk.deleteAgent(id);
  }

  @Get("listings")
  listings() {
    return this.desk.listListings();
  }

  @Post("listings/import")
  importListings(@Body() body: { csv: string }) {
    return this.desk.importCsv(body.csv ?? "");
  }

  @Get("conversations")
  conversations() {
    return this.desk.listConversations();
  }

  @Get("conversations/:id")
  conversation(@Param("id") id: string) {
    return this.desk.getConversation(id);
  }

  @Post("conversations/:id/approve")
  approve(
    @Param("id") id: string,
    @Body() body: { messageId: string; body?: string },
  ) {
    return this.desk.approve(id, body.messageId, body.body);
  }

  @Post("conversations/:id/agent")
  agentAction(@Param("id") id: string, @Body() body: { action: "ack" | "confirm" | "decline" }) {
    return this.desk.agentAction(id, body.action);
  }

  @Post("conversations/:id/reply")
  reply(@Param("id") id: string, @Body() body: { body: string }) {
    return this.desk.agentReply(id, body.body ?? "");
  }

  @Get("metrics")
  metrics() {
    return this.desk.metrics();
  }

  @Post("simulator/inbound")
  simulatorInbound(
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
      voice: body.voice,
      transcriptHint: body.transcript,
      audioBase64: body.audioBase64,
      mimeType: body.mimeType,
    });
  }

  @Get("simulator/thread")
  thread(@Query("phone") phone: string) {
    return this.desk.simulatorThread(phone || "+971551000001");
  }

  @Post("admin/reset")
  reset() {
    return this.desk.resetDemo();
  }

  @Post("admin/sla-check")
  sla() {
    return this.desk.runSlaCheck();
  }
}

interface WaPayload {
  entry?: Array<{
    changes?: Array<{
      value?: {
        contacts?: Array<{ profile?: { name?: string } }>;
        messages?: Array<{
          id: string;
          from: string;
          type?: string;
          text?: { body?: string };
          audio?: { id?: string };
          voice?: { id?: string };
          interactive?: {
            button_reply?: { id?: string; title?: string };
            list_reply?: { id?: string; title?: string };
          };
        }>;
      };
    }>;
  }>;
}
