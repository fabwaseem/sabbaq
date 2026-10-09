export interface MembershipRow {
  id: string;
  workspaceId: string;
  role: string;
}

export interface MemberUser {
  workspaceId: string | null;
  role: string;
  lastWorkspaceId?: string | null;
  /** Undefined when the loader did not read memberships (legacy callers and test doubles). */
  memberships?: MembershipRow[];
}

export const MEMBERSHIP_SELECT = { id: true, workspaceId: true, role: true } as const;

/** The membership a fresh session opens: last used, then the legacy home workspace, then the oldest. */
export function defaultMembership(user: MemberUser): MembershipRow | null {
  const rows = user.memberships ?? [];
  if (!rows.length) return null;
  const last = user.lastWorkspaceId?.trim();
  const home = user.workspaceId?.trim();
  return (
    (last ? rows.find((row) => row.workspaceId === last) : undefined) ??
    (home ? rows.find((row) => row.workspaceId === home) : undefined) ??
    rows[0] ??
    null
  );
}

/**
 * Workspace and role for a non-superadmin session.
 * A signed membership id that no longer exists means the person was removed: return "revoked".
 * Users with no membership rows yet (pre-backfill) keep the legacy `User.workspaceId` and `User.role`.
 */
export function membershipForSession(
  user: MemberUser,
  claims: { membershipId?: string; workspaceId?: string },
): { workspaceId: string | null; role: string; membershipId: string | null } | "revoked" {
  const rows = user.memberships;
  if (!rows?.length) {
    if (claims.membershipId && rows) return "revoked";
    return { workspaceId: user.workspaceId?.trim() || null, role: user.role, membershipId: null };
  }
  if (claims.membershipId) {
    const signed = rows.find((row) => row.id === claims.membershipId);
    return signed ? pick(signed) : "revoked";
  }
  const wanted = claims.workspaceId?.trim();
  const chosen = (wanted ? rows.find((row) => row.workspaceId === wanted) : undefined) ?? defaultMembership(user);
  return chosen ? pick(chosen) : "revoked";
}

function pick(row: MembershipRow) {
  return { workspaceId: row.workspaceId, role: row.role, membershipId: row.id };
}
