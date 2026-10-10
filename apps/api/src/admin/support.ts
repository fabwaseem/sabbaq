export function normalPhone(value: string): string {
  return value.replace(/[^\d+]/g, "");
}

export function maskLeadPhone(phone: string): string {
  const tail = phone.replace(/\D/g, "").slice(-4);
  return `••••${tail}`;
}

export function isExactPhoneQuery(q: string): boolean {
  return normalPhone(q).replace(/\D/g, "").length >= 8 && !/[a-z]/i.test(q);
}

export function matchConversations<T extends { id: string; leadPhone: string; leadName: string | null }>(rows: T[], q: string): T[] {
  const needle = q.trim();
  if (!needle) return rows.slice(0, 50);
  if (isExactPhoneQuery(needle)) {
    const wanted = normalPhone(needle);
    return rows.filter((row) => normalPhone(row.leadPhone) === wanted);
  }
  const lower = needle.toLowerCase();
  return rows.filter((row) => row.id === needle || (row.leadName ?? "").toLowerCase().includes(lower)).slice(0, 50);
}

export function presentConversations<T extends { id: string; leadPhone: string; leadName: string | null; workspaceId: string; status: string }>(
  rows: T[],
  unmask: boolean,
) {
  return rows.map((row) => ({
    id: row.id,
    workspaceId: row.workspaceId,
    leadName: row.leadName,
    status: row.status,
    leadPhone: unmask ? row.leadPhone : maskLeadPhone(row.leadPhone),
  }));
}
