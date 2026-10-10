import { Body, Controller, Header, Post, Res, UnauthorizedException, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { AdminApiKeyGuard } from "../admin-demo.controller";
import { AdminPublic } from "./admin-perm";
import { AdminUsers, writeAdminCookie } from "./admin-users";

@Controller("admin")
@UseGuards(AdminApiKeyGuard)
export class AdminSessionController {
  constructor(private readonly users: AdminUsers) {}

  @Post("session")
  @Header("Cache-Control", "no-store")
  @AdminPublic()
  async session(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const email = typeof body === "object" && body && "email" in body ? String((body as { email?: unknown }).email ?? "") : "";
    const password = typeof body === "object" && body && "password" in body && typeof (body as { password?: unknown }).password === "string"
      ? (body as { password: string }).password
      : "";
    if (!email.trim() || !password) throw new UnauthorizedException({ ok: false, error: "invalid" });
    const token = await this.users.openSession(email, password);
    writeAdminCookie(res, token, (process.env.NODE_ENV ?? "") === "production");
    return { ok: true as const };
  }
}
