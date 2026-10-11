import { Controller, Get, Header, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AdminPerm, AdminSessionGuard, type AdminActor } from "./admin-perm";

@Controller("admin")
@UseGuards(AdminSessionGuard)
export class AdminMeController {
  @Get("me")
  @Header("Cache-Control", "no-store")
  @AdminPerm("overview.read")
  me(@Req() req: Request & { adminActor?: AdminActor }) {
    const actor = req.adminActor;
    return { ok: true as const, email: actor?.email ?? "", role: actor?.role ?? "", nav: actor?.nav ?? [] };
  }
}
