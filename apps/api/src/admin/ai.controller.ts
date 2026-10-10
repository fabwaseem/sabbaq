import { BadRequestException, Body, ConflictException, Controller, Get, Header, NotFoundException, Param, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { activeProvider } from "../llm";
import { geminiUsable } from "../llm-gate";
import { AuditLog } from "../audit";
import { PrismaService } from "../prisma.service";
import { killOn } from "./flags";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";
import { effectiveProvider, parseAiOverride } from "./ai-config";

@Controller("admin/ai")
@UseGuards(AdminSessionGuard)
export class AdminAiController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLog,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @AdminPerm("ai.read")
  async show() {
    const setting = await this.prisma.platformSetting.findUnique({ where: { key: "llm.provider" } });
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
