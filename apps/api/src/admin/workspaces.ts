export interface WorkspaceListRow {
  id: string;
  slug: string;
  name: string;
  plan: string | null;
  billingStatus: string | null;
}

/** An unset billing filter keeps rows whose plan is null. */
export function filterWorkspaces<T extends WorkspaceListRow>(rows: T[], query: { billingStatus?: string; q?: string }): T[] {
  const status = query.billingStatus?.trim() ?? "";
  const q = query.q?.trim().toLowerCase() ?? "";
  return rows.filter((row) => {
    if (status && row.billingStatus !== status) return false;
    if (!q) return true;
    return `${row.name} ${row.slug} ${row.plan ?? ""}`.toLowerCase().includes(q);
  });
}
