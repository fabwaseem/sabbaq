import { createHmac, randomBytes, timingSafeEqual } from "crypto";

export interface DeskSessionClaims {
  workspaceId: string;
  role: string;
  email: string;
  superadmin: boolean;
  sessionVersion: number;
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
  /** Pass null to sign a legacy cookie with no session id. */
  sid?: string | null;
}

export function newSessionId(): string {
  return randomBytes(16).toString("base64url");
}

/** Same `v1.<body>.<hex>` cookie the dashboard signs. */
export function signDeskSession(claims: DeskSessionInput, secret: string, exp: number): string {
  const sid = claims.sid === null ? "" : claims.sid?.trim() || newSessionId();
  const payload: DeskSessionClaims = {
    workspaceId: claims.workspaceId,
    role: claims.role,
    email: claims.email,
    superadmin: claims.superadmin,
    sessionVersion: claims.sessionVersion ?? 0,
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
    const workspaceId = typeof parsed.workspaceId === "string" ? parsed.workspaceId : "";
    if (!superadmin && !workspaceId) return null;
    const sid = typeof parsed.sid === "string" ? parsed.sid.trim() : "";
    return {
      workspaceId,
      role: typeof parsed.role === "string" ? parsed.role : "",
      email: parsed.email,
      superadmin,
      sessionVersion: typeof parsed.sessionVersion === "number" ? parsed.sessionVersion : 0,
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
