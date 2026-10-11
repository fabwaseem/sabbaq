export interface AdminUserRow {
  id: string;
  email: string;
  role: string;
  disabledAt: Date | null;
  memberships: Array<{ id: string; workspaceId: string; role: string; workspaceName?: string | null }>;
}

export function filterAdminUsers<T extends { email: string }>(rows: T[], q?: string): T[] {
  const needle = q?.trim().toLowerCase() ?? "";
  if (!needle) return rows;
  return rows.filter((row) => row.email.toLowerCase().includes(needle));
}

export function presentAdminUser(row: AdminUserRow) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    disabledAt: row.disabledAt ? row.disabledAt.toISOString() : null,
    memberships: row.memberships.map((membership) => ({
      id: membership.id,
      workspaceId: membership.workspaceId,
      workspaceName: membership.workspaceName ?? null,
      role: membership.role,
      roleMismatch: membership.role !== row.role,
    })),
  };
}

const MEMBER_ROLES = ["owner", "manager", "agent"] as const;

export function accountDisabled(user: { disabledAt?: Date | null } | null | undefined): boolean {
  return Boolean(user?.disabledAt);
}

export function disablePatch(user: { superadmin: boolean; sessionVersion: number }, now: Date) {
  if (user.superadmin) return { ok: false as const, error: "superadmin_user" };
  return { ok: true as const, data: { disabledAt: now, sessionVersion: user.sessionVersion + 1 } };
}

export function enablePatch() {
  return { disabledAt: null as null };
}

export function membershipRoleChange(input: {
  role: string;
  currentRole: string;
  ownerCount: number;
  homeWorkspace: boolean;
}) {
  if (!(MEMBER_ROLES as readonly string[]).includes(input.role)) return { ok: false as const, error: "role" };
  if (input.currentRole === "owner" && input.role !== "owner" && input.ownerCount <= 1) {
    return { ok: false as const, error: "last_owner" };
  }
  return { ok: true as const, role: input.role, updateUserRole: input.homeWorkspace };
}

export function resetAuditMeta(sent: { emailed: boolean; link?: string }) {
  return { emailed: sent.emailed };
}

export function loginEventRow(input: { email: string; userId?: string | null; success: boolean; ip?: string | null; password?: string }) {
  return {
    email: input.email.trim().toLowerCase(),
    userId: input.userId ?? null,
    success: input.success,
    ip: input.ip ?? null,
  };
}
