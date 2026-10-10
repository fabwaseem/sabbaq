export interface AnnouncementWindow {
  locale: string;
  startsAt: Date;
  endsAt: Date;
  body?: string;
}

export function announcementsOverlap(left: AnnouncementWindow, right: AnnouncementWindow): boolean {
  if (left.startsAt >= right.endsAt || right.startsAt >= left.endsAt) return false;
  return left.locale === "all" || right.locale === "all" || left.locale === right.locale;
}

export function activeAnnouncement<T extends AnnouncementWindow>(rows: T[], now: Date, locale: string): T | null {
  return rows.find((row) => row.startsAt <= now && row.endsAt > now && (row.locale === "all" || row.locale === locale)) ?? null;
}

export function parseAnnouncement(body: unknown, now = new Date()): { ok: true; value: { body: string; locale: string; startsAt: Date; endsAt: Date } } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "body" };
  const record = body as { body?: unknown; locale?: unknown; startsAt?: unknown; endsAt?: unknown };
  const text = typeof record.body === "string" ? record.body.trim() : "";
  if (!text || text.length > 280) return { ok: false, error: "body" };
  const locale = record.locale === "ar" || record.locale === "all" ? record.locale : record.locale === "en" ? "en" : "";
  if (!locale) return { ok: false, error: "locale" };
  const startsAt = new Date(typeof record.startsAt === "string" ? record.startsAt : now.toISOString());
  const endsAt = new Date(typeof record.endsAt === "string" ? record.endsAt : "");
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) return { ok: false, error: "window" };
  return { ok: true, value: { body: text, locale, startsAt, endsAt } };
}
