const INVITE_KINDS = new Set(["invite", "reset", "verify"]);

export function presentInvites<T extends { id: string; email: string; kind: string; expiresAt: Date; usedAt: Date | null; tokenHash?: string; passwordHash?: string }>(rows: T[]) {
  return rows.filter((row) => INVITE_KINDS.has(row.kind)).map((row) => ({
    id: row.id,
    email: row.email,
    kind: row.kind,
    expiresAt: row.expiresAt.toISOString(),
    usedAt: row.usedAt ? row.usedAt.toISOString() : null,
  }));
}

export function inviteAcceptable(row: { usedAt: Date | null; expiresAt: Date }, now = new Date()) {
  return !row.usedAt && row.expiresAt.getTime() > now.getTime();
}
