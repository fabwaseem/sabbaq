import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { canPerform, productMode, type DeskAction } from "@sabbaq/core";
import { readDeskSession, type DeskSessionClaims } from "./signed-session";
import { secretsEqual } from "../admin/admin-demo";
import {
  isAdminKeyPath,
  isHealthPath,
  isInboundEmailWebhookPath,
  isPaddleWebhookPath,
  isPublicDemoPath,
  isPublicSignupStatusPath,
  requestPath,
} from "../desk/desk.guard";
import { membershipForSession, type MemberUser } from "../workspace/membership";

export type DeskPermission = DeskAction | "session";

export interface SessionUser extends MemberUser {
  id: string;
  email: string;
  role: string;
  superadmin: boolean;
  sessionVersion: number;
  workspaceId: string | null;
  disabledAt?: Date | null;
}

export interface DeskActor {
  userId: string;
  email: string;
  role: string;
  superadmin: boolean;
  workspaceId: string | null;
  membershipId: string | null;
  sessionVersion: number;
  impersonating: boolean;
  viewOnly: boolean;
}

type HeaderBag = Record<string, string | string[] | undefined>;

export interface ProductRequest {
  method?: string;
  path?: string;
  url?: string;
  headers?: HeaderBag;
  header?: (name: string) => string | undefined;
}

export function permissionFor(method: string, rawPath: string): DeskPermission | "public" | "auth" | "deny" {
  const path = stripPrefix(requestPath(rawPath));
  const verb = method.toUpperCase();
  if (isHealthPath(requestPath(rawPath)) || path.includes("/webhooks/whatsapp")) return "public";
  if (verb === "POST" && (isPaddleWebhookPath(path) || isInboundEmailWebhookPath(path))) return "public";
  if (isPublicDemoPath(requestPath(rawPath)) || isPublicDemoPath(path)) return "public";
  if (verb === "GET" && (isPublicSignupStatusPath(requestPath(rawPath)) || isPublicSignupStatusPath(path))) return "public";
  if (verb === "GET" && (requestPath(rawPath) === "/v1/maintenance" || path === "/maintenance")) return "public";
  if (isAdminKeyPath(requestPath(rawPath)) || isAdminKeyPath(path)) return "public";
  if (
    verb === "POST" &&
    (path === "/auth/login" ||
      path === "/auth/forgot" ||
      path === "/auth/reset" ||
      path === "/auth/accept" ||
      path === "/auth/demo-attempt" ||
      path === "/auth/impersonate" ||
      path === "/auth/signup" ||
      path === "/auth/verify" ||
      path === "/auth/verify/resend" ||
      path === "/auth/magic" ||
      path === "/auth/magic/accept" ||
      path === "/auth/google/start" ||
      path === "/auth/google/callback")
  ) {
    return "auth";
  }
  if (verb === "GET" && path === "/session") return "session";
  if (verb === "GET" && path === "/session/workspaces") return "session";
  if (verb === "POST" && path === "/session/workspace") return "session";
  // Signed in, workspace optional: a verified signup creates its first workspace here.
  if (verb === "POST" && path === "/workspaces") return "session";
  if (verb === "POST" && (path === "/auth/revoke" || path === "/auth/logout" || path === "/auth/impersonate/exit")) return "session";
  // Workspace admin moved to the admin app (/admin/console, admin key only). No session reaches these.
  if (path === "/admin/workspaces" || path === "/admin/users" || path === "/admin/invites") return "deny";
  if (path === "/admin/superadmin" || path.startsWith("/admin/superadmin/")) return "deny";
  if (verb === "POST" && path === "/admin/sla-check") return "workspaces";
  if (verb === "GET" && path === "/costs") return "billing";
  // Plan and trial days left show in the inbox banner; starting the trial is the owner's call.
  if (verb === "GET" && path === "/billing") return "inbox";
  if (verb === "POST" && (path === "/billing/trial" || path === "/billing/checkout" || path === "/billing/portal")) return "billing";
  if (path === "/whatsapp/signup" || path === "/whatsapp/disconnect" || path === "/whatsapp/system-token" || path === "/whatsapp/test") return "whatsapp";
  if (path === "/whatsapp/templates/sync" || path === "/whatsapp/templates/submit") return "whatsapp";
  if (verb === "GET" && (path === "/whatsapp/connection" || path === "/whatsapp/templates")) return "settings";
  if (verb === "GET" && path === "/users") return "users";
  if (verb === "POST" && path === "/users/invite") return "users";
  if (verb === "POST" && /^\/users\/[^/]+\/reset$/.test(path)) return "users";
  if (verb === "DELETE" && /^\/users\/[^/]+$/.test(path)) return "users";
  if (verb === "POST" && /^\/conversations\/[^/]+\/(reply|approve|agent|handoff)$/.test(path)) return "reply";
  // Read-only for anyone who works the inbox: SLA, shadow flag, brand name, and the agent roster.
  if (verb === "GET" && (path === "/settings" || path === "/agents")) return "inbox";
  if (verb === "GET" && path === "/announcements") return "inbox";
  if (verb === "GET" && (path === "/onboarding" || path === "/onboarding/golive")) return "inbox";
  if (verb === "PUT" && path === "/onboarding") return "settings";
  if (verb === "POST" && path === "/playground/turn") return "settings";
  if (verb === "POST" && /^\/onboarding\/[^/]+\/(complete|skip|viewed)$/.test(path)) return "settings";
  if (verb === "GET" && path === "/inbound-email") return "inbox";
  if (verb === "POST" && path === "/inbound-email/rotate") return "settings";
  if (verb === "GET" && (path === "/leads/export" || path === "/consent/export" || path === "/viewings/today" || path === "/reports/weekly")) return "inbox";
  if (path === "/conversations" || path.startsWith("/conversations/")) return "inbox";
  // Agents quote stock while they answer a lead. Writes, the feed, and the CSV template stay on settings.
  if (verb === "GET" && path === "/listings") return "inbox";
  if (
    path === "/settings" ||
    path === "/agents" ||
    path.startsWith("/agents/") ||
    path === "/listings" ||
    path.startsWith("/listings/") ||
    path === "/knowledge" ||
    path.startsWith("/knowledge/") ||
    path === "/metrics" ||
    path.startsWith("/metrics/") ||
    path === "/reports/weekly" ||
    path === "/reports/agents" ||
    path === "/crm/deliveries" ||
    path === "/crm/test" ||
    /^\/crm\/deliveries\/[^/]+\/resend$/.test(path) ||
    path === "/simulator/inbound" ||
    path === "/simulator/thread" ||
    path === "/admin/reset"
  ) {
    return "settings";
  }
  return "deny";
}

export function roleAllows(actor: { role?: string | null; superadmin?: boolean | null }, permission: DeskPermission): boolean {
  if (permission === "session") return true;
  return canPerform(actor, permission);
}

export function workspaceRequired(permission: DeskPermission | "deny"): boolean {
  return permission !== "session" && permission !== "workspaces";
}

export async function resolveProductActor(input: {
  token: string | undefined;
  secret: string;
  now?: number;
  loadUser: (email: string) => Promise<SessionUser | null>;
  /** Primary-key lookup. Cookies with no sid skip it and stay valid until they expire. */
  sessionRevoked?: (sid: string) => Promise<boolean>;
}): Promise<DeskActor> {
  const claims = readDeskSession(input.token, input.secret, input.now ?? Date.now());
  if (!claims) throw new UnauthorizedException("Sign in required");
  if (claims.sid && input.sessionRevoked && (await input.sessionRevoked(claims.sid))) {
    throw new UnauthorizedException("Sign in required");
  }
  const user = await input.loadUser(claims.email);
  if (!user || user.disabledAt) throw new UnauthorizedException("Sign in required");
  if (!versionsMatch(claims, user)) throw new UnauthorizedException("Sign in required");
  const base = { userId: user.id, email: user.email, sessionVersion: user.sessionVersion ?? 0 };
  // Superadmin comes from User.superadmin only. An owner membership never grants it.
  if (user.superadmin === true) {
    const workspaceId = claims.workspaceId?.trim() || user.workspaceId?.trim() || null;
    const member = workspaceId ? user.memberships?.find((row) => row.workspaceId === workspaceId) : undefined;
    return {
      ...base,
      role: member?.role ?? user.role,
      superadmin: true,
      workspaceId,
      membershipId: member?.id ?? null,
      impersonating: claims.impersonating === true,
      viewOnly: claims.impersonating === true && claims.viewOnly !== false,
    };
  }
  const access = membershipForSession(user, claims);
  if (access === "revoked") throw new UnauthorizedException("Sign in required");
  return { ...base, ...access, superadmin: false, impersonating: false, viewOnly: false };
}

/** Product mode ignores x-workspace-id and x-superadmin. Demo mode leaves the request alone. */
export async function authorizeProductRequest(
  req: ProductRequest,
  deps: {
    secret: string;
    now?: number;
    loadUser: (email: string) => Promise<SessionUser | null>;
    sessionRevoked?: (sid: string) => Promise<boolean>;
  },
): Promise<void> {
  if (!productMode()) return;
  const path = requestPath(req.path || req.url || "");
  const kind = permissionFor(req.method || "GET", path);
  if (kind === "public" || kind === "auth") return;
  const actor = await resolveProductActor({
    token: headerOf(req, "x-desk-session"),
    secret: deps.secret,
    now: deps.now,
    loadUser: deps.loadUser,
    sessionRevoked: deps.sessionRevoked,
  });
  writeActor(req, actor);
  if (actor.viewOnly && !viewOnlyAllows(req.method || "GET", path)) {
    throw new ForbiddenException({ ok: false, error: "view_only" });
  }
  if (kind === "deny" || !roleAllows(actor, kind)) throw new ForbiddenException("Not allowed");
  if (workspaceRequired(kind) && !actor.workspaceId) throw new UnauthorizedException("Workspace required");
}

function viewOnlyAllows(method: string, rawPath: string): boolean {
  const verb = method.toUpperCase();
  if (verb === "GET" || verb === "HEAD") return true;
  return verb === "POST" && stripPrefix(requestPath(rawPath)) === "/auth/impersonate/exit";
}

function versionsMatch(claims: DeskSessionClaims, user: SessionUser): boolean {
  return secretsEqual(String(claims.sessionVersion ?? 0), String(user.sessionVersion ?? 0));
}

function writeActor(req: ProductRequest, actor: DeskActor): void {
  if (!req.headers) req.headers = {};
  req.headers["x-workspace-id"] = actor.workspaceId ?? "";
  req.headers["x-superadmin"] = actor.superadmin ? "1" : "0";
  req.headers["x-desk-role"] = actor.role;
  req.headers["x-desk-email"] = actor.email;
  req.headers["x-desk-membership"] = actor.membershipId ?? "";
  req.headers["x-desk-impersonating"] = actor.impersonating ? "1" : "0";
}

function headerOf(req: ProductRequest, name: string): string | undefined {
  const direct = req.header?.(name) ?? req.header?.(name.toLowerCase());
  if (typeof direct === "string" && direct) return direct;
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0];
  return raw;
}

function stripPrefix(path: string): string {
  if (path === "/v1") return "/";
  return path.startsWith("/v1/") ? path.slice(3) : path;
}
