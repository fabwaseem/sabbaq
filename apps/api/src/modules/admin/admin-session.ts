export interface AdminSessionRow {
  sid: string;
  adminUserId: string;
  expiresAt: Date;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface AdminSessionStore {
  adminSession?: {
    create: (args: { data: { sid: string; adminUserId: string; expiresAt: Date; ip: string | null; userAgent: string | null } }) => Promise<unknown>;
    findUnique: (args: { where: { sid: string } }) => Promise<AdminSessionRow | null>;
    delete: (args: { where: { sid: string } }) => Promise<unknown>;
  };
}

export async function createAdminSession(input: {
  store: AdminSessionStore;
  sid: string;
  adminUserId: string;
  expiresAt: Date;
  ip?: string | null;
  userAgent?: string | null;
}): Promise<void> {
  const sessions = input.store.adminSession;
  if (!sessions?.create) throw new Error("admin sessions are unavailable");
  await sessions.create({
    data: {
      sid: input.sid,
      adminUserId: input.adminUserId,
      expiresAt: input.expiresAt,
      ip: clip(input.ip, 64),
      userAgent: clip(input.userAgent, 200),
    },
  });
}

export async function findLiveAdminSession(store: AdminSessionStore, sid: string, now = Date.now()): Promise<AdminSessionRow | null> {
  const row = store.adminSession ? await store.adminSession.findUnique({ where: { sid } }) : null;
  if (!row || row.expiresAt.getTime() <= now) return null;
  return row;
}

export async function deleteAdminSession(store: AdminSessionStore, sid: string): Promise<void> {
  if (!store.adminSession) return;
  try {
    await store.adminSession.delete({ where: { sid } });
  } catch {
    // Already gone is a signed-out session.
  }
}

function clip(value: string | null | undefined, max: number): string | null {
  const text = value?.trim() ?? "";
  if (!text) return null;
  return text.slice(0, max);
}
