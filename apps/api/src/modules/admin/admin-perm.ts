import {
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { adminCan, adminMutatingMethod, adminNav, isAdminAction, resolveSessionSecret, type AdminAction } from "@sabbaq/core";
import { secretsEqual } from "./admin-demo";
import { ADMIN_COOKIE, readAdminSession, type AdminUserStore } from "./admin-users";
import { findLiveAdminSession, type AdminSessionStore } from "./admin-session";
import { PrismaService } from "../common/prisma.service";
import { ipAllowed } from "./security-policy";

export const ADMIN_PERM_KEY = "admin:perm";
export const ADMIN_PUBLIC_KEY = "admin:public";

export const AdminPerm = (action: AdminAction) => SetMetadata(ADMIN_PERM_KEY, action);
export const AdminPublic = () => SetMetadata(ADMIN_PUBLIC_KEY, true);

export interface AdminActor {
  adminUserId: string;
  email: string;
  role: string;
  nav: string[];
  sid: string;
}

export function cookieValue(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

export function missingAdminPerms(controllers: Array<{ name: string; prototype: object }>): string[] {
  const missing: string[] = [];
  for (const controller of controllers) {
    for (const name of Object.getOwnPropertyNames(controller.prototype)) {
      if (name === "constructor") continue;
      const fn = (controller.prototype as Record<string, unknown>)[name];
      if (typeof fn !== "function") continue;
      const perm = Reflect.getMetadata(ADMIN_PERM_KEY, fn);
      const open = Reflect.getMetadata(ADMIN_PUBLIC_KEY, fn) === true;
      if (!isAdminAction(String(perm ?? "")) && !open) missing.push(`${controller.name}.${name}`);
    }
  }
  return missing;
}

export async function authorizeAdmin(input: {
  method: string;
  cookieHeader?: string;
  action: AdminAction;
  resource?: string;
  secret: string;
  store: AdminUserStore & AdminSessionStore;
  now?: number;
}): Promise<AdminActor> {
  const claims = readAdminSession(cookieValue(input.cookieHeader, ADMIN_COOKIE), input.secret, input.now);
  if (!claims) throw new UnauthorizedException({ ok: false, error: "unauthorized" });
  const session = await findLiveAdminSession(input.store, claims.sid, input.now);
  if (!session || session.adminUserId !== claims.adminUserId) throw new UnauthorizedException({ ok: false, error: "unauthorized" });
  const user = input.store.adminUser ? await input.store.adminUser.findUnique({ where: { email: claims.email } }) : null;
  if (!user || user.id !== claims.adminUserId || user.disabledAt || !secretsEqual(String(user.sessionVersion), String(claims.sessionVersion))) {
    throw new UnauthorizedException({ ok: false, error: "unauthorized" });
  }
  if (user.role === "readonly" && adminMutatingMethod(input.method)) {
    throw new ForbiddenException({ ok: false, error: "readonly" });
  }
  if (!adminCan(user.role, input.action, input.resource)) {
    throw new ForbiddenException({ ok: false, error: "forbidden" });
  }
  return { adminUserId: user.id, email: user.email, role: user.role, nav: adminNav(user.role), sid: claims.sid };
}

@Injectable()
export class AdminSessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const open = this.reflector.get<boolean>(ADMIN_PUBLIC_KEY, context.getHandler());
    if (open) return true;
    const action = this.reflector.get<string>(ADMIN_PERM_KEY, context.getHandler());
    if (!isAdminAction(action)) throw new ForbiddenException({ ok: false, error: "forbidden" });
    const req = context.switchToHttp().getRequest<{ method?: string; headers?: { cookie?: string; "cf-connecting-ip"?: string }; adminActor?: AdminActor }>();
    req.adminActor = await authorizeAdmin({
      method: req.method ?? "GET",
      cookieHeader: req.headers?.cookie,
      action,
      secret: resolveSessionSecret(process.env),
      store: this.prisma,
    });
    await this.rejectOutsideAllowlist(req);
    return true;
  }

  private async rejectOutsideAllowlist(req: { headers?: { cookie?: string; "cf-connecting-ip"?: string } }): Promise<void> {
    const find = this.prisma.platformSetting?.findUnique;
    if (typeof find !== "function") return;
    let row: { value?: string } | null = null;
    try {
      row = await find({ where: { key: "security.ip_allowlist" } });
    } catch {
      return;
    }
    const list = row?.value?.trim() ?? "";
    if (!list) return;
    if (!ipAllowed(list, req.headers?.["cf-connecting-ip"])) {
      throw new ForbiddenException({ ok: false, error: "ip" });
    }
  }
}
