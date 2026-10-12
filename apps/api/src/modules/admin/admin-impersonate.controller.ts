import { BadRequestException, Body, Controller, Header, NotFoundException, Post, Req, UseGuards } from "@nestjs/common";
import { productMode } from "@sabbaq/core";
import type { Request } from "express";
import { AuditLog } from "../common/audit";
import { operatorIp } from "./admin-console";
import { AuthService } from "../auth/auth.service";
import { appOrigin } from "../mail/mailer";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";

@Controller("admin")
@UseGuards(AdminSessionGuard)
export class AdminImpersonateController {
  constructor(
    private readonly auth: AuthService,
    private readonly audit: AuditLog,
  ) {}

  @Post("impersonate")
  @Header("Cache-Control", "no-store")
  @AdminPerm("impersonate")
  async impersonate(@Req() req: Request & { adminActor?: AdminActor }, @Body() body: unknown) {
    if (!productMode()) throw new NotFoundException({ ok: false, error: "product_mode_off" });
    const workspaceId = typeof body === "object" && body && "workspaceId" in body && typeof (body as { workspaceId?: unknown }).workspaceId === "string"
      ? (body as { workspaceId: string }).workspaceId.trim()
      : "";
    if (!workspaceId) throw new BadRequestException({ ok: false, error: "invalid" });
    const actor = req.adminActor?.email ?? "";
    const minted = await this.auth.mintImpersonation({ actorEmail: actor, workspaceId });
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
    return { ok: true as const, url: url.toString(), expiresAt: minted.expiresAt.toISOString(), workspace: minted.workspace };
  }
}
