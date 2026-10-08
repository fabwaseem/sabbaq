import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { loadConfig } from "./config";

@Injectable()
export class DeskGuard implements CanActivate {
  private readonly key = loadConfig().internalKey;

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      method?: string;
      path?: string;
      url?: string;
      header: (name: string) => string | undefined;
    }>();
    const path = requestPath(req.path || req.url || "");
    if (isHealthPath(path) || path.includes("/webhooks/whatsapp")) return true;
    if (req.method === "POST" && isPublicDemoPath(path)) return true;
    if (req.header("x-desk-key") === this.key) return true;
    throw new UnauthorizedException("Missing desk key");
  }
}

/** Drop a query string and a trailing slash so only the real health routes are public. */
export function requestPath(raw: string): string {
  const withoutQuery = raw.split("?")[0] ?? "";
  const trimmed = withoutQuery.replace(/\/+$/, "");
  return trimmed || "/";
}

export function isHealthPath(path: string): boolean {
  return path === "/health" || path === "/v1/health";
}

/** Exact demo-request paths only. The global prefix is sometimes present and sometimes not. */
export function isPublicDemoPath(path: string): boolean {
  return path === "/v1/public/demo-request" || path === "/public/demo-request";
}
