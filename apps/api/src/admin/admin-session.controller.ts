import { Body, Controller, Header, Post, Res, UnauthorizedException, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { AdminApiKeyGuard } from "../admin-demo.controller";
import { AdminPublic } from "./admin-perm";
import { AdminUsers, writeAdminCookie } from "./admin-users";

function textField(body: unknown, name: string): string {
  if (!body || typeof body !== "object" || !(name in body)) return "";
  const value = (body as Record<string, unknown>)[name];
  return typeof value === "string" ? value : "";
}

@Controller("admin")
@UseGuards(AdminApiKeyGuard)
export class AdminSessionController {
  constructor(private readonly users: AdminUsers) {}

  @Post("session")
  @Header("Cache-Control", "no-store")
  @AdminPublic()
  async session(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const email = textField(body, "email");
    const password = textField(body, "password");
    const code = textField(body, "code");
    if (!email.trim() || !password) throw new UnauthorizedException({ ok: false, error: "invalid" });
    const token = await this.users.openSession(email, password, code || undefined);
    writeAdminCookie(res, token, (process.env.NODE_ENV ?? "") === "production");
    return { ok: true as const };
  }
}
