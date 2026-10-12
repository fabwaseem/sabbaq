export interface WorkspaceSessionClaims {
  workspaceId: string;
  role: string;
  email: string;
  superadmin: boolean;
  sessionVersion?: number;
  /** The Membership row this session acts through. Absent on superadmin and pre-membership cookies. */
  membershipId?: string;
  /** Absent on cookies signed before per-session logout. Those stay valid until they expire. */
  sid?: string;
}

/** A superadmin may open another workspace. The demo password cookie is not a session. */
export function switchWorkspaceClaims(
  claims: WorkspaceSessionClaims,
  workspaceId: string,
): WorkspaceSessionClaims | null {
  if (!claims.superadmin) return null;
  const next = workspaceId.trim();
  if (!next) return null;
  return {
    workspaceId: next,
    role: claims.role,
    email: claims.email,
    superadmin: true,
    ...(typeof claims.sessionVersion === "number" ? { sessionVersion: claims.sessionVersion } : {}),
    ...(typeof claims.sid === "string" && claims.sid ? { sid: claims.sid } : {}),
  };
}

/** Membership ids are cuids or backfilled `mb_<md5>`. Anything else in a cookie is ignored. */
export function cleanMembershipId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const id = value.trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : undefined;
}
