import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { cleanMembershipId } from "@sabbaq/core";

export interface DeskSessionClaims {
  workspaceId: string;
  role: string;
  email: string;
  superadmin: boolean;
  sessionVersion: number;
  /** The Membership this session acts through. Absent on superadmin and pre-membership cookies. */
  membershipId?: string;
  /** Set only on the 15-minute session the admin app's "Open" issues. */
  impersonating?: boolean;
  /** Impersonation is read-only. Mutations return 403 except exit. */
  viewOnly?: boolean;
  /** Missing on cookies signed before per-session logout. */
  sid?: string;
  exp: number;
}

export interface DeskSessionInput {
  workspaceId: string;
  role: string;
  email: string;
  superadmin: boolean;
  sessionVersion?: number;
  membershipId?: string | null;
  impersonating?: boolean;
  viewOnly?: boolean;
  /** Pass null to sign a legacy cookie with no session id. */
  sid?: string | null;
}

export function newSessionId(): string {
  return randomBytes(16).toString("base64url");
}

/** Same `v1.<body>.<hex>` cookie the dashboard signs. */
export function signDeskSession(claims: DeskSessionInput, secret: string, exp: number): string {
  const membershipId = cleanMembershipId(claims.membershipId);
  const sid = claims.sid === null ? "" : claims.sid?.trim() || newSessionId();
  const payload: DeskSessionClaims = {
    workspaceId: claims.workspaceId,
    role: claims.role,
    email: claims.email,
    superadmin: claims.superadmin,
    sessionVersion: claims.sessionVersion ?? 0,
    ...(membershipId ? { membershipId } : {}),
    ...(claims.impersonating ? { impersonating: true, viewOnly: true } : {}),
    ...(sid ? { sid } : {}),
    exp,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("hex");
  return `v1.${body}.${sig}`;
}

export function readDeskSession(token: string | undefined, secret: string, now = Date.now()): DeskSessionClaims | null {
  if (!token?.startsWith("v1.")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const body = parts[1];
  const sig = parts[2];
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret).update(body).digest("hex");
  if (!fixedEqual(expected, sig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<DeskSessionClaims>;
    if (typeof parsed.exp !== "number" || parsed.exp < now) return null;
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
      ...(parsed.impersonating === true && superadmin ? { impersonating: true, viewOnly: parsed.viewOnly !== false } : {}),
      ...(sid ? { sid } : {}),
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

function fixedEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
