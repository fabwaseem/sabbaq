export interface ReportRecipient {
  name: string;
  contact: string;
  weekday: number;
  time: string;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Stored for the weekly CSV. Nothing is emailed or sent from this list. */
export function normalizeReportRecipients(value: unknown): ReportRecipient[] {
  if (!Array.isArray(value)) return [];
  const rows: ReportRecipient[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as { name?: unknown; contact?: unknown; weekday?: unknown; time?: unknown };
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const contact = typeof row.contact === "string" ? row.contact.trim() : "";
    const weekday = typeof row.weekday === "number" ? row.weekday : Number(row.weekday);
    const time = typeof row.time === "string" ? row.time.trim() : "";
    if (!name || !contact || !Number.isInteger(weekday) || weekday < 0 || weekday > 6 || !TIME.test(time)) continue;
    rows.push({ name, contact, weekday, time });
  }
  return rows;
}
