import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { cleanMembershipId, resolveSessionSecret, sharedDemoPasswordAccepted } from "@sabbaq/core";

export interface SessionClaims {
  workspaceId: string;
  role: string;
  email: string;
  superadmin: boolean;
  sessionVersion: number;
  /** The Membership this session acts through. Absent on superadmin and pre-membership cookies. */
  membershipId?: string;
  /** Set only on the 15-minute session the admin app's "Open" issues. */
  impersonating?: boolean;
  viewOnly?: boolean;
  /** Missing on cookies signed before per-session logout. */
  sid?: string;
  exp: number;
}

export function sessionToken(): string {
  return createHmac("sha256", secret()).update("awwal-ok").digest("hex");
}

export function passwordOk(password: string): boolean {
  return sharedDemoPasswordAccepted(password, process.env);
}

export function signSession(
  claims: {
    workspaceId: string;
    role: string;
    email: string;
    superadmin: boolean;
    sessionVersion?: number;
    membershipId?: string | null;
    impersonating?: boolean;
    viewOnly?: boolean;
    /** Pass null to keep a legacy cookie with no session id. */
    sid?: string | null;
  },
  maxAgeSec = 60 * 60 * 24 * 14,
): string {
  const membershipId = cleanMembershipId(claims.membershipId);
  const sid = claims.sid === null ? "" : claims.sid?.trim() || randomBytes(16).toString("base64url");
  const payload: SessionClaims = {
    workspaceId: claims.workspaceId,
    role: claims.role,
    email: claims.email,
    superadmin: claims.superadmin,
    sessionVersion: claims.sessionVersion ?? 0,
    ...(membershipId ? { membershipId } : {}),
    ...(claims.impersonating ? { impersonating: true, viewOnly: true } : {}),
    ...(sid ? { sid } : {}),
    exp: Date.now() + maxAgeSec * 1000,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret()).update(body).digest("hex");
  return `v1.${body}.${sig}`;
}

export function readSession(token: string | undefined): SessionClaims | null {
  if (!token?.startsWith("v1.")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const body = parts[1];
  const sig = parts[2];
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret()).update(body).digest("hex");
  const left = Buffer.from(expected);
  const right = Buffer.from(sig);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<SessionClaims>;
    if (typeof parsed.exp !== "number" || parsed.exp < Date.now()) return null;
    if (typeof parsed.email !== "string" || !parsed.email) return null;
    const superadmin = parsed.superadmin === true;
    // Empty workspace is a real state: a superadmin, or a verified signup before its first workspace.
    const workspaceId = typeof parsed.workspaceId === "string" ? parsed.workspaceId : "";
    const membershipId = cleanMembershipId(parsed.membershipId);
    const sid = typeof parsed.sid === "string" ? parsed.sid.trim() : "";
    return {
      workspaceId,
      role: typeof parsed.role === "string" ? parsed.role : "",
      email: parsed.email,
      superadmin,
      sessionVersion: typeof parsed.sessionVersion === "number" ? parsed.sessionVersion : 0,
      ...(membershipId ? { membershipId } : {}),
      ...(parsed.impersonating === true && superadmin ? { impersonating: true, viewOnly: true } : {}),
      ...(sid ? { sid } : {}),
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

function secret(): string {
  return resolveSessionSecret(process.env);
}
