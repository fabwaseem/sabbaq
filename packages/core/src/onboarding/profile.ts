import type { BusinessHours, DayHours, WeekdayKey } from "../listings/slots";

export const WEEKDAYS: readonly WeekdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * RERA / ORN licence: 4 to 20 digits once whitespace is removed. Only the digits are stored.
 * Empty input clears it. Anything else is invalid and returns null.
 */
export function normalizeLicence(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/\s+/g, "");
  if (digits === "") return "";
  return /^\d{4,20}$/.test(digits) ? digits : null;
}

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

function clock(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export type HoursCheck = { ok: true; hours: BusinessHours } | { ok: false; day: WeekdayKey | null };

/** Every weekday is `{ open, close }` in `HH:mm` with open before close, or null for closed. */
export function checkBusinessHours(value: unknown): HoursCheck {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, day: null };
  const input = value as Record<string, unknown>;
  const hours: BusinessHours = {};
  for (const day of WEEKDAYS) {
    const raw = input[day];
    if (raw === null || raw === undefined) {
      hours[day] = null;
      continue;
    }
    if (typeof raw !== "object" || Array.isArray(raw)) return { ok: false, day };
    const { open, close } = raw as Partial<DayHours>;
    if (typeof open !== "string" || typeof close !== "string" || !CLOCK.test(open) || !CLOCK.test(close)) {
      return { ok: false, day };
    }
    if (clock(open) >= clock(close)) return { ok: false, day };
    hours[day] = { open, close };
  }
  return { ok: true, hours };
}

/** At least one of `en` and `ar`, in that order. Null when nothing valid is left. */
export function parseLanguages(value: unknown): Array<"en" | "ar"> | null {
  if (!Array.isArray(value)) return null;
  const picked = (["en", "ar"] as const).filter((lang) => value.includes(lang));
  return picked.length ? [...picked] : null;
}
