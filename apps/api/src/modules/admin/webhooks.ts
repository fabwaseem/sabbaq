const UNRESOLVED = new Set(["pending", "failed", "dead"]);

export interface WebhookListRow {
  id: string;
  provider: string;
  workspaceId: string | null;
  status: string;
  attempts: number;
  lastError: string | null;
  dedupeKey: string;
  lane: string;
  receivedAt: Date;
  nextAttemptAt: Date;
  payload?: unknown;
}

export function filterWebhookEvents(rows: WebhookListRow[], query: { provider?: string; status?: string; workspaceId?: string; q?: string; includeDone?: boolean }) {
  const q = query.q?.trim() ?? "";
  if (q.length > 80) return { ok: false as const, error: "query_too_long" };
  const needle = q.toLowerCase();
  const events = rows.filter((row) => {
    if (query.provider && row.provider !== query.provider) return false;
    if (query.workspaceId && row.workspaceId !== query.workspaceId) return false;
    if (query.status) {
      if (row.status !== query.status) return false;
    } else if (!query.includeDone && !UNRESOLVED.has(row.status)) return false;
    if (needle && !`${row.dedupeKey} ${row.lastError ?? ""}`.toLowerCase().includes(needle)) return false;
    return true;
  });
  return {
    ok: true as const,
    events: events.map((row) => ({
      id: row.id,
      provider: row.provider,
      label: row.provider === "paddle" ? "Paddle" : "WhatsApp",
      workspaceId: row.workspaceId,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError,
      lane: row.lane,
      receivedAt: row.receivedAt.toISOString(),
      nextAttemptAt: row.nextAttemptAt.toISOString(),
    })),
  };
}

export function webhookRetryAllowed(status: string) {
  if (status === "done" || status === "processing") return { ok: false as const, error: "not_retryable" };
  return { ok: true as const };
}
