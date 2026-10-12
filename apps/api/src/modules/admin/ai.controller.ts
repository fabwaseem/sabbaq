import { BadRequestException, Body, ConflictException, Controller, Get, Header, Inject, NotFoundException, Optional, Param, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import { Prisma } from "../../generated/prisma/client";
import type { Request } from "express";
import { activeProvider } from "../llm/llm";
import { geminiUsable } from "../llm/llm-gate";
import { AuditLog } from "../common/audit";
import { PrismaService } from "../common/prisma.service";
import { killOn } from "./flags";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { effectiveProvider, parseAiOverride } from "./ai-config";
import { GUARDRAIL_NAMES, monthBounds } from "@sabbaq/core";
import { groupMonthCosts, parseCap } from "./ai-costs";
import { flagNote, scoreEval, type EvalFixture } from "./eval-run";
import { parseFaqs } from "../workspace/tenancy";
import { KnowledgeIngest } from "../knowledge/knowledge-ingest";
import { withSystemScope } from "../workspace/workspace-scope";

@Controller("admin/ai")
@UseGuards(AdminSessionGuard)
export class AdminAiController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
    @Optional() @Inject(KnowledgeIngest) private readonly knowledge?: KnowledgeIngest,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.read")
  async show() {
    const setting = await this.prisma.platformSetting.findUnique({ where: { key: "llm.provider" } });
    const fallback = await this.prisma.platformSetting.findUnique({ where: { key: "llm.fallback" } });
    const killed = await killOn(this.prisma, "kill.llm");
    return {
      ok: true as const,
      provider: effectiveProvider({
        envProvider: activeProvider(),
        platformProvider: setting?.value ?? null,
        killed,
      }),
      geminiDisclosed: geminiUsable(),
      killLlm: killed,
      fallback: fallback?.value !== "off",
      guards: GUARDRAIL_NAMES,
    };
  }

  @Put("defaults")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.write")
  async defaults(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: { provider?: string; model?: string }) {
    const parsed = this.parsed(body);
    await this.saveSetting("llm.provider", parsed.provider ?? "", req.adminActor?.email ?? "");
    await this.saveSetting("llm.reply_model", parsed.model ?? "", req.adminActor?.email ?? "");
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "ai.config", meta: { provider: parsed.provider, model: parsed.model } });
    return { ok: true as const, provider: parsed.provider, model: parsed.model };
  }

  @Put("workspaces/:id")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.write")
  async workspace(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { provider?: string; model?: string }) {
    const row = await this.prisma.workspace.findUnique({ where: { id }, select: { id: true } });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    const parsed = this.parsed(body);
    await this.prisma.workspace.update({ where: { id }, data: { llmProvider: parsed.provider, llmReplyModel: parsed.model } });
    await this.audit.record({
      actorEmail: req.adminActor?.email ?? "",
      action: "ai.config",
      workspaceId: id,
      targetId: id,
      meta: { provider: parsed.provider, model: parsed.model },
    });
    return { ok: true as const, provider: parsed.provider, model: parsed.model };
  }

  @Get("prompts")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.read")
  async prompts() {
    const rows = await this.prisma.promptVersion.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
    return { ok: true as const, prompts: rows, guards: GUARDRAIL_NAMES };
  }

  @Post("prompts")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.write")
  async savePrompt(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: { workspaceId?: string | null; kind?: string; body?: string; restoreId?: string }) {
    const actor = req.adminActor?.email ?? "";
    if (body.restoreId) {
      const previous = await this.prisma.promptVersion.findUnique({ where: { id: body.restoreId } });
      if (!previous) throw new NotFoundException({ ok: false, error: "not_found" });
      const created = await this.prisma.promptVersion.create({
        data: { workspaceId: previous.workspaceId, kind: previous.kind, body: previous.body, createdBy: actor },
      });
      await this.audit.record({ actorEmail: actor, action: "ai.prompt", workspaceId: previous.workspaceId, targetId: created.id, meta: { kind: previous.kind } });
      return { ok: true as const, id: created.id, restored: true };
    }
    const kind = body.kind === "note" ? "note" : "persona";
    const text = (body.body ?? "").trim();
    if (!text) throw new BadRequestException({ ok: false, error: "body" });
    const created = await this.prisma.promptVersion.create({
      data: { workspaceId: body.workspaceId ?? null, kind, body: text, createdBy: actor },
    });
    await this.audit.record({ actorEmail: actor, action: "ai.prompt", workspaceId: body.workspaceId ?? null, targetId: created.id, meta: { kind } });
    return { ok: true as const, id: created.id };
  }

  @Put("workspaces/:id/faqs")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.write")
  async faqs(@Param("id") id: string, @Body() body: { faqs?: unknown }) {
    const faqs = parseFaqs(body.faqs);
    if (!faqs) throw new BadRequestException({ ok: false, error: "faqs" });
    const row = await this.prisma.workspace.findUnique({ where: { id }, select: { id: true } });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    await this.prisma.workspace.update({ where: { id }, data: { faqs: faqs as unknown as Prisma.InputJsonValue } });
    return { ok: true as const, count: faqs.length };
  }

  @Get("evals")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.read")
  async evals() {
    const rows = await this.prisma.evalRun.findMany({ orderBy: { createdAt: "desc" }, take: 30 });
    return { ok: true as const, runs: rows };
  }

  @Post("evals/run")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.write")
  async runEval(@Body() body: { cases?: EvalFixture[] }) {
    const score = scoreEval(body.cases ?? []);
    const run = await this.prisma.evalRun.create({ data: { suite: "reply", ...score } });
    return { ok: true as const, run };
  }

  @Post("flags")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.write")
  async flag(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: { messageId?: string; workspaceId?: string; rating?: string; note?: string }) {
    const note = flagNote(body.note ?? "");
    if (!note.ok) throw new BadRequestException({ ok: false, error: note.error });
    const rating = body.rating === "down" ? "down" : "up";
    const messageId = (body.messageId ?? "").trim();
    const workspaceId = (body.workspaceId ?? "").trim();
    if (!messageId || !workspaceId) throw new BadRequestException({ ok: false, error: "message" });
    const authorEmail = req.adminActor?.email ?? "";
    const saved = await this.prisma.replyFlag.upsert({
      where: { messageId_authorEmail: { messageId, authorEmail } },
      update: { rating, note: note.note, workspaceId },
      create: { messageId, workspaceId, rating, note: note.note, authorEmail },
    });
    await this.audit.record({ actorEmail: authorEmail, action: "ai.flag", workspaceId, targetId: messageId, meta: { rating } });
    return { ok: true as const, id: saved.id, rating: saved.rating };
  }

  @Get("costs")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.read")
  async costs(@Query("month") month?: string) {
    let bounds: { start: Date; end: Date };
    try {
      bounds = monthBounds(month ?? "", "Asia/Dubai");
    } catch {
      throw new BadRequestException({ ok: false, error: "month" });
    }
    const events = await this.prisma.costEvent.findMany({
      where: { createdAt: { gte: bounds.start, lt: bounds.end } },
      select: { workspaceId: true, model: true, usd: true, inputTokens: true, outputTokens: true, createdAt: true },
    });
    const workspaces = await this.prisma.workspace.findMany({ select: { id: true, llmMonthlyCapUsd: true } });
    const caps = new Map(workspaces.map((row: { id: string; llmMonthlyCapUsd: number | null }) => [row.id, row.llmMonthlyCapUsd]));
    return { ok: true as const, month, rows: groupMonthCosts(events, month ?? "", caps) };
  }

  @Put("workspaces/:id/cap")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.write")
  async cap(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string, @Body() body: { llmMonthlyCapUsd?: unknown }) {
    const parsed = parseCap(body.llmMonthlyCapUsd);
    if (!parsed.ok) throw new BadRequestException({ ok: false, error: parsed.error });
    const row = await this.prisma.workspace.findUnique({ where: { id }, select: { id: true } });
    if (!row) throw new NotFoundException({ ok: false, error: "not_found" });
    await this.prisma.workspace.update({ where: { id }, data: { llmMonthlyCapUsd: parsed.cap } });
    await this.audit.record({ actorEmail: req.adminActor?.email ?? "", action: "ai.cap", workspaceId: id, targetId: id, meta: { cap: parsed.cap } });
    return { ok: true as const, cap: parsed.cap };
  }

  @Put("fallback")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.write")
  async fallback(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: { enabled?: boolean }) {
    const value = body.enabled === false ? "off" : "on";
    const actor = req.adminActor?.email ?? "";
    await this.saveSetting("llm.fallback", value, actor);
    await this.audit.record({ actorEmail: actor, action: "flag.set", targetId: "llm.fallback", meta: { key: "llm.fallback", value } });
    return { ok: true as const, enabled: value === "on" };
  }

  @Get("ingest")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.read")
  async ingest(@Query("status") status?: string, @Query("workspaceId") workspaceId?: string) {
    const open = ["queued", "syncing", "error"];
    if (status && !open.includes(status)) throw new BadRequestException({ ok: false, error: "status" });
    const rows = await withSystemScope(async () =>
      this.prisma.knowledgeSource.findMany({
        where: { status: status ?? { in: open }, ...(workspaceId ? { workspaceId } : {}) },
        select: { id: true, workspaceId: true, kind: true, status: true, title: true, error: true, attempts: true },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
    );
    return { ok: true as const, sources: rows };
  }

  @Post("ingest/:id/reprocess")
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.write")
  async reprocess(@Req() req: Request & { adminActor?: AdminActor }, @Param("id") id: string) {
    const source = await withSystemScope(async () =>
      this.prisma.knowledgeSource.findUnique({ where: { id }, select: { id: true, workspaceId: true } }),
    );
    if (!source) throw new NotFoundException({ ok: false, error: "not_found" });
    await withSystemScope(async () =>
      this.prisma.knowledgeSource.update({
        where: { id },
        data: { status: "queued", attempts: 0, nextAttemptAt: null, error: null },
      }),
    );
    await this.knowledge?.request(id, source.workspaceId);
    await this.audit.record({
      actorEmail: req.adminActor?.email ?? "",
      action: "ai.reprocess",
      workspaceId: source.workspaceId,
      targetId: id,
      meta: { sourceId: id },
    });
    return { ok: true as const, status: "queued" as const };
  }

  private parsed(body: { provider?: string; model?: string }) {
    const parsed = parseAiOverride(body, geminiUsable());
    if (!parsed.ok) {
      if (parsed.error === "gemini_not_disclosed") throw new ConflictException({ ok: false, error: parsed.error });
      throw new BadRequestException({ ok: false, error: parsed.error });
    }
    return parsed;
  }

  private async saveSetting(key: string, value: string, updatedBy: string) {
    await this.prisma.platformSetting.upsert({
      where: { key },
      update: { value, updatedBy },
      create: { key, value, updatedBy },
    });
  }
}
