export function funnelCounts(rows: Array<{ billingStatus: string | null }>): { created: number; started: number; active: number } {
  return {
    created: rows.length,
    started: rows.filter((row) => row.billingStatus === "trialing" || row.billingStatus === "active" || row.billingStatus === "past_due").length,
    active: rows.filter((row) => row.billingStatus === "active").length,
  };
}

export function channelCounts(rows: Array<{ channel: string | null }>): Array<{ channel: string; count: number }> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const channel = row.channel?.trim() || "unknown";
    counts.set(channel, (counts.get(channel) ?? 0) + 1);
  }
  return [...counts.entries()].map(([channel, count]) => ({ channel, count }));
}

export function leakTable(rows: Array<{ workspaceId: string; name: string; leads: number; leaked: number }>): Array<{ workspaceId: string; name: string; leads: number; leaked: number; percent: number }> {
  return rows
    .filter((row) => row.leads >= 5)
    .map((row) => ({ ...row, percent: Math.round((row.leaked / row.leads) * 1000) / 10 }))
    .sort((a, b) => b.percent - a.percent)
    .slice(0, 20);
}

export function sendTooSoon(last: Date | null, now = new Date()): boolean {
  if (!last) return false;
  return now.getTime() - last.getTime() < 60 * 60 * 1000;
}

export function cohortTable(
  workspaces: Array<{ id: string; createdAt: Date }>,
  days: Array<{ workspaceId: string; day: Date; leads: number }>,
): Array<{ week: string; signed: number; returned: number }> {
  const groups = new Map<string, { ids: Set<string>; start: number }>();
  for (const row of workspaces) {
    const week = isoWeek(row.createdAt);
    const group = groups.get(week) ?? { ids: new Set<string>(), start: row.createdAt.getTime() };
    group.ids.add(row.id);
    group.start = Math.min(group.start, row.createdAt.getTime());
    groups.set(week, group);
  }
  return [...groups.entries()].map(([week, group]) => {
    const seen = new Set(
      days.filter((day) => group.ids.has(day.workspaceId) && day.leads > 0 && day.day.getTime() > group.start + 7 * 24 * 60 * 60 * 1000).map((day) => day.workspaceId),
    );
    return { week, signed: group.ids.size, returned: seen.size };
  });
}

function isoWeek(at: Date): string {
  const date = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
