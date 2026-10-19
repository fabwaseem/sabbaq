import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { secretsEqual } from "../admin/admin-demo";
import { loadConfig } from "../common/config";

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
    if (req.method === "POST" && (isPaddleWebhookPath(path) || isInboundEmailWebhookPath(path))) return true;
    if (req.method === "POST" && isPublicDemoPath(path)) return true;
    if (req.method === "GET" && isPublicSignupStatusPath(path)) return true;
    if (req.method === "GET" && isPublicMaintenancePath(path)) return true;
    // The admin app routes use ADMIN_API_KEY on their own controllers. They do not accept the desk key.
    if (isAdminKeyPath(path)) return true;
    const presented = req.header("x-desk-key") ?? "";
    const match = presented ? secretsEqual(presented, this.key) : false;
    if (!presented) secretsEqual("missing-desk-key", this.key);
    if (match) return true;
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
  return path === "/health" || path === "/v1/health" || path === "/api/health";
}

/** Paddle signs its body; the route checks that instead of a desk key or session. */
export function isPaddleWebhookPath(path: string): boolean {
  return path === "/v1/webhooks/paddle" || path === "/webhooks/paddle";
}

/** The inbound mail worker signs the raw bytes. A desk key is not the check. */
export function isInboundEmailWebhookPath(path: string): boolean {
  return path === "/v1/webhooks/inbound-email" || path === "/webhooks/inbound-email";
}

/** Exact demo-request paths only. The global prefix is sometimes present and sometimes not. */
export function isPublicDemoPath(path: string): boolean {
  return path === "/v1/public/demo-request" || path === "/public/demo-request";
}

/** Exact signup-status paths only. The dashboard reads this before a session exists. */
export function isPublicSignupStatusPath(path: string): boolean {
  return path === "/v1/public/signup-status" || path === "/public/signup-status";
}

/** Dashboard middleware reads this before a session exists. */
export function isPublicMaintenancePath(path: string): boolean {
  return path === "/v1/maintenance" || path === "/maintenance";
}

/** List and update routes for the internal demo desk. Ids are a single path segment. */
export function isAdminDemoDeskPath(path: string): boolean {
  return (
    path === "/v1/admin/demo-desk" ||
    path === "/admin/demo-desk" ||
    /^\/v1\/admin\/demo-desk\/[a-z0-9]+$/i.test(path) ||
    /^\/admin\/demo-desk\/[a-z0-9]+$/i.test(path)
  );
}

/** Workspaces, invites, and the webhook inbox for the admin app. Segments are ids or fixed words. */
export function isAdminConsolePath(path: string): boolean {
  return /^(\/v1)?\/admin\/console(\/[A-Za-z0-9_-]+)+$/.test(path);
}

/** Password login and the signed-in console identity. */
export function isAdminSessionPath(path: string): boolean {
  return path === "/v1/admin/session" || path === "/admin/session" || path === "/v1/admin/session/logout" || path === "/admin/session/logout" || path === "/v1/admin/me" || path === "/admin/me";
}

/** TOTP enrolment. The admin server calls these with the API key. */
export function isAdminTotpPath(path: string): boolean {
  return (
    path === "/v1/admin/totp/setup" ||
    path === "/admin/totp/setup" ||
    path === "/v1/admin/totp/confirm" ||
    path === "/admin/totp/confirm"
  );
}

/** Private table filters. */
export function isAdminSavedViewPath(path: string): boolean {
  return /^(\/v1)?\/admin\/saved-views(\/[A-Za-z0-9_-]+)?$/.test(path);
}

/** Audit list. */
export function isAdminAuditPath(path: string): boolean {
  return path === "/v1/admin/audit" || path === "/admin/audit";
}

/** Flags and kill switches. */
export function isAdminFlagsPath(path: string): boolean {
  return path === "/v1/admin/flags" || path === "/admin/flags" || path === "/v1/admin/kill" || path === "/admin/kill";
}

/** Read-only view-as. */
export function isAdminImpersonatePath(path: string): boolean {
  return path === "/v1/admin/impersonate" || path === "/admin/impersonate";
}

/** Manual rollup. */
export function isAdminRollupPath(path: string): boolean {
  return path === "/v1/admin/rollups/run" || path === "/admin/rollups/run";
}

/** Morning dashboard. */
export function isAdminOverviewPath(path: string): boolean {
  return path === "/v1/admin/overview" || path === "/admin/overview";
}

/**
 * Workspace detail and console actions. The bare `/admin/workspaces` path stays
 * closed: product sessions are denied there, and the console list lives at `/index`.
 */
export function isAdminWorkspacesPath(path: string): boolean {
  return /^(\/v1)?\/admin\/workspaces\/[A-Za-z0-9_-]+(\/[a-z0-9/-]+)?$/.test(path);
}

/** Brokerage people. The bare `/admin/users` path stays closed. */
export function isAdminUsersPath(path: string): boolean {
  return /^(\/v1)?\/admin\/users\/[A-Za-z0-9_-]+(\/(verify|reset|revoke|disable|enable|logins|limits))?$/.test(path) || /^(\/v1)?\/admin\/memberships\/[A-Za-z0-9_-]+\/role$/.test(path);
}

export function isAdminInvitesPath(path: string): boolean {
  return /^(\/v1)?\/admin\/invites\/(?:index|[A-Za-z0-9_-]+\/revoke)$/.test(path);
}

export function isAdminSupportPath(path: string): boolean {
  return /^(\/v1)?\/admin\/support\/conversations(\/[A-Za-z0-9_-]+)?$/.test(path) || /^(\/v1)?\/admin\/support\/messages\/[A-Za-z0-9_-]+\/retry$/.test(path);
}

export function isAdminWhatsappPath(path: string): boolean {
  return /^(\/v1)?\/admin\/whatsapp\/(numbers(\/[A-Za-z0-9_-]+\/refresh)?|templates|workspaces\/[A-Za-z0-9_-]+\/(connect|templates\/(sync|submit)))$/.test(path);
}

export function isAdminWebhooksPath(path: string): boolean {
  return /^(\/v1)?\/admin\/webhooks(\/[A-Za-z0-9_-]+(\/(retry|payload))?)?$/.test(path);
}

export function isAdminAiPath(path: string): boolean {
  return /^(\/v1)?\/admin\/ai(\/.*)?$/.test(path);
}

export function isAdminSalesPath(path: string): boolean {
  return /^(\/v1)?\/admin\/demo-requests\/[A-Za-z0-9]+$/.test(path) || /^(\/v1)?\/admin\/sales(\/.*)?$/.test(path);
}

export function isAdminBillingPath(path: string): boolean {
  return /^(\/v1)?\/admin\/billing(\/.*)?$/.test(path);
}

export function isAdminSystemPath(path: string): boolean {
  return /^(\/v1)?\/admin\/system(\/.*)?$/.test(path);
}

export function isAdminAnnouncePath(path: string): boolean {
  return /^(\/v1)?\/admin\/(announcements|maintenance)$/.test(path);
}

export function isAdminMailPath(path: string): boolean {
  return /^(\/v1)?\/admin\/mail(\/preview)?$/.test(path);
}

export function isAdminSitePath(path: string): boolean {
  return /^(\/v1)?\/admin\/site(\/.*)?$/.test(path);
}

export function isAdminSettingsPath(path: string): boolean {
  return path === "/v1/admin/settings" || path === "/admin/settings";
}

export function isAdminReportsPath(path: string): boolean {
  return /^(\/v1)?\/admin\/reports(\/.*)?$/.test(path);
}

export function isAdminSecurityPath(path: string): boolean {
  return /^(\/v1)?\/admin\/security(\/.*)?$/.test(path);
}

/** Every route that authenticates with ADMIN_API_KEY instead of the desk key or a session. */
export function isAdminKeyPath(path: string): boolean {
  return (
    isAdminDemoDeskPath(path) ||
    isAdminConsolePath(path) ||
    isAdminSessionPath(path) ||
    isAdminTotpPath(path) ||
    isAdminSavedViewPath(path) ||
    isAdminAuditPath(path) ||
    isAdminFlagsPath(path) ||
    isAdminImpersonatePath(path) ||
    isAdminRollupPath(path) ||
    isAdminOverviewPath(path) ||
    isAdminWorkspacesPath(path) ||
    isAdminUsersPath(path) ||
    isAdminInvitesPath(path) ||
    isAdminSupportPath(path) ||
    isAdminWhatsappPath(path) ||
    isAdminWebhooksPath(path) ||
    isAdminAiPath(path) ||
    isAdminBillingPath(path) ||
    isAdminSalesPath(path) ||
    isAdminSitePath(path) ||
    isAdminSettingsPath(path) ||
    isAdminReportsPath(path) ||
    isAdminSecurityPath(path) ||
    isAdminMailPath(path) ||
    isAdminAnnouncePath(path) ||
    isAdminSystemPath(path)
  );
}
