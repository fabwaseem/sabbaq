import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { loadConfig } from "./config";

@Injectable()
export class DeskGuard implements CanActivate {
  private readonly key = loadConfig().internalKey;

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{ path?: string; url?: string; header: (name: string) => string }>();
    const path = req.path || req.url || "";
    if (path.includes("/health") || path.includes("/webhooks/whatsapp")) return true;
    if (req.header("x-desk-key") === this.key) return true;
    throw new UnauthorizedException("Missing desk key");
  }
}
