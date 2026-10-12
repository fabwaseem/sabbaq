import { monthBounds } from "@sabbaq/core";

export interface MonthCostEvent {
  workspaceId: string;
  model: string | null;
  usd: number;
  inputTokens: number;
  outputTokens: number;
  createdAt: Date | string;
}

export interface MonthCostRow {
  workspaceId: string;
  model: string;
  usd: number;
  inputTokens: number;
  outputTokens: number;
  cap: number | null;
  percent: number | null;
}

export function groupMonthCosts(events: MonthCostEvent[], month: string, caps: ReadonlyMap<string, number | null>): MonthCostRow[] {
  const bounds = monthBounds(month, "Asia/Dubai");
  const grouped = new Map<string, MonthCostRow>();
  for (const event of events) {
    const at = new Date(event.createdAt);
    if (at < bounds.start || at >= bounds.end) continue;
    const model = event.model ?? "";
    const key = `${event.workspaceId}\0${model}`;
    const row = grouped.get(key) ?? {
      workspaceId: event.workspaceId,
      model,
      usd: 0,
      inputTokens: 0,
      outputTokens: 0,
      cap: caps.get(event.workspaceId) ?? null,
      percent: null,
    };
    row.usd += event.usd;
    row.inputTokens += event.inputTokens;
    row.outputTokens += event.outputTokens;
    grouped.set(key, row);
  }
  for (const row of grouped.values()) {
    row.percent = row.cap != null && row.cap > 0 ? Math.round((row.usd / row.cap) * 100) : null;
  }
  return [...grouped.values()].sort((left, right) => right.usd - left.usd);
}

export function parseCap(value: unknown): { ok: true; cap: number | null } | { ok: false; error: "cap" } {
  if (value === null) return { ok: true, cap: null };
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1000) return { ok: false, error: "cap" };
  return { ok: true, cap: value };
}
