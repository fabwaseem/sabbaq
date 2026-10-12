import { Body, Controller, Header, Post, Req, Res, UnauthorizedException, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import { AdminApiKeyGuard } from "./admin-demo.controller";
import { PrismaService } from "../common/prisma.service";
import { resolveSessionSecret } from "@sabbaq/core";
import { AdminPublic, cookieValue } from "./admin-perm";
import { deleteAdminSession, type AdminSessionStore } from "./admin-session";
import { AuditLog } from "../common/audit";
import { adminLoginFailureMeta } from "./admin-audit";
import { loginEventRow } from "./admin-users-query";
import { ADMIN_COOKIE, AdminUsers, clearAdminCookie, readAdminSession, writeAdminCookie } from "./admin-users";

function textField(body: unknown, name: string): string {
  if (!body || typeof body !== "object" || !(name in body)) return "";
  const value = (body as Record<string, unknown>)[name];
  return typeof value === "string" ? value : "";
}

function headerText(req: Request | undefined, name: string): string | null {
  const value = req?.headers?.[name];
  return typeof value === "string" ? value : null;
}

function clientIp(req: Request | undefined): string | null {
  const forwarded = headerText(req, "x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || null;
  return req?.ip ?? null;
}

@Controller("admin")
@UseGuards(AdminApiKeyGuard)
export class AdminSessionController {
  constructor(
    private readonly users: AdminUsers,
    private readonly prisma: PrismaService,
    private readonly audit?: AuditLog,
  ) {}

  @Post("session")
  @Header("Cache-Control", "no-store")
  @AdminPublic()
  async session(@Body() body: unknown, @Res({ passthrough: true }) res: Response, @Req() req: Request) {
    const email = textField(body, "email");
    const password = textField(body, "password");
    const code = textField(body, "code");
    if (!email.trim() || !password) throw new UnauthorizedException({ ok: false, error: "invalid" });
    try {
      const token = await this.users.openSession(email, password, code || undefined, {
        ip: clientIp(req),
        userAgent: headerText(req, "user-agent"),
      });
      await this.audit?.record({ actorEmail: email, action: "admin.login", ip: clientIp(req) });
      await this.prisma.loginEvent?.create({ data: loginEventRow({ email, success: true, ip: clientIp(req) }) })?.catch(() => undefined);
      writeAdminCookie(res, token, (process.env.NODE_ENV ?? "") === "production");
      return { ok: true as const };
    } catch (error) {
      await this.audit?.record({ actorEmail: email, action: "admin.login_failed", ip: clientIp(req), meta: adminLoginFailureMeta() }).catch(() => undefined);
      await this.prisma.loginEvent?.create({ data: loginEventRow({ email, success: false, ip: clientIp(req), password }) })?.catch(() => undefined);
      throw error;
    }
  }

  @Post("session/logout")
  @Header("Cache-Control", "no-store")
  @AdminPublic()
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const claims = readAdminSession(cookieValue(req.headers.cookie, ADMIN_COOKIE), resolveSessionSecret(process.env));
    if (claims?.sid) await deleteAdminSession(this.prisma as unknown as AdminSessionStore, claims.sid);
    clearAdminCookie(res, (process.env.NODE_ENV ?? "") === "production");
    return { ok: true as const };
  }
}
