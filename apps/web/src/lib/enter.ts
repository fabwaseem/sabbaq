export const IMPERSONATION_MAX_AGE_SEC = 15 * 60;
const CODE_MAX = 128;

export interface ImpersonationClaims {
  workspaceId: string;
  role: string;
  email: string;
  superadmin: true;
  sessionVersion: number;
  impersonating: true;
  viewOnly: true;
}

/** Base64url from the API. Anything else is not worth a round trip. */
export function readEnterCode(raw: string | null): string | null {
  const code = raw?.trim() ?? "";
  if (!code || code.length > CODE_MAX || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
  return code;
}

/** Only a complete superadmin claim set becomes a cookie. */
export function impersonationClaims(body: unknown): ImpersonationClaims | null {
  if (!body || typeof body !== "object") return null;
  const row = body as Record<string, unknown>;
  if (row.superadmin !== true || row.impersonating !== true) return null;
  if (typeof row.workspaceId !== "string" || !row.workspaceId.trim()) return null;
  if (typeof row.email !== "string" || !row.email.includes("@")) return null;
  return {
    workspaceId: row.workspaceId,
    role: typeof row.role === "string" ? row.role : "",
    email: row.email,
    superadmin: true,
    sessionVersion: typeof row.sessionVersion === "number" ? row.sessionVersion : 0,
    impersonating: true,
    viewOnly: true,
  };
}

/** Secure when the browser reached us over HTTPS, directly or through the proxy. */
export function secureRequest(url: string, forwardedProto: string | null): boolean {
  const proto = forwardedProto?.split(",")[0]?.trim().toLowerCase();
  if (proto) return proto === "https";
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}
