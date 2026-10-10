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

const SENSITIVE_KEY = /token|password|secret|phone|body|text|code|link/i;

export function stripSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => stripSensitive(item));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY.test(key)) continue;
    out[key] = stripSensitive(item);
  }
  return out;
}

export function presentThread(input: {
  messages: Array<{ id: string; direction: string; body: string; status: string; phone: string; meta: unknown }>;
  unmask: boolean;
}) {
  return {
    messages: input.messages.slice(0, 200).map((message) => ({
      id: message.id,
      direction: message.direction,
      body: message.body,
      status: message.status,
      phone: input.unmask ? message.phone : maskLeadPhone(message.phone),
      meta: stripSensitive(message.meta),
    })),
  };
}

export function piiAccessRow(input: { actorEmail: string; conversationId: string; reason: string; body?: string }) {
  return { actorEmail: input.actorEmail, conversationId: input.conversationId, reason: input.reason.trim() };
}

export function retryDecision(input: { status: string; windowOpen: boolean; sendsKilled: boolean }) {
  if (input.status === "sent") return { ok: false as const, error: "sent" };
  if (input.sendsKilled) return { ok: false as const, error: "sends_paused" };
  if (!input.windowOpen) return { ok: false as const, error: "window_closed" };
  return { ok: true as const };
}
