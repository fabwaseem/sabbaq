import { createHmac } from "crypto";

export interface SessionClaims {
  workspaceId: string;
  role: string;
  email: string;
  superadmin: boolean;
  exp: number;
}

export function sessionToken(): string {
  const secret = process.env.SESSION_SECRET || "dev-session-secret";
  return createHmac("sha256", secret).update("awwal-ok").digest("hex");
}

export function passwordOk(password: string): boolean {
  return password === (process.env.DEMO_PASSWORD || "demo");
}

export function signSession(claims: Omit<SessionClaims, "exp">, maxAgeSec = 60 * 60 * 24 * 14): string {
  const payload: SessionClaims = { ...claims, exp: Date.now() + maxAgeSec * 1000 };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret()).update(body).digest("hex");
  return `v1.${body}.${sig}`;
}

export function readSession(token: string | undefined): SessionClaims | null {
  if (!token?.startsWith("v1.")) return null;
  const [, body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret()).update(body).digest("hex");
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff !== 0) return null;
  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionClaims;
    if (!claims.workspaceId || claims.exp < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

function secret(): string {
  return process.env.SESSION_SECRET || "dev-session-secret";
}
