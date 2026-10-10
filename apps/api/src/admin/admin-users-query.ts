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
