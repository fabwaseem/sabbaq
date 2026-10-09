export interface ViewingSlot {
  id: string;
  titleEn: string;
  titleAr: string;
  labelEn: string;
  labelAr: string;
}

export const VIEWING_SLOTS: ViewingSlot[] = [
  {
    id: "slot:tomorrow_10",
    titleEn: "Tomorrow 10:00",
    titleAr: "غداً 10:00",
    labelEn: "tomorrow at 10:00 GST",
    labelAr: "غداً الساعة 10:00 صباحاً",
  },
  {
    id: "slot:tomorrow_16",
    titleEn: "Tomorrow 16:00",
    titleAr: "غداً 16:00",
    labelEn: "tomorrow at 16:00 GST",
    labelAr: "غداً الساعة 16:00 عصراً",
  },
  {
    id: "slot:sat_11",
    titleEn: "Saturday 11:00",
    titleAr: "السبت 11:00",
    labelEn: "Saturday at 11:00 GST",
    labelAr: "السبت الساعة 11:00 صباحاً",
  },
];

export type WeekdayKey = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

export interface DayHours {
  open: string;
  close: string;
}

export type BusinessHours = Partial<Record<WeekdayKey, DayHours | null>>;

export interface SlotRules {
  slotMinutes: number;
  minNoticeMinutes: number;
  maxDaysAhead: number;
  maxOffered: number;
  fixedDemoSlots?: boolean;
}

export const DEMO_BUSINESS_HOURS: BusinessHours = {
  sun: { open: "09:00", close: "18:00" },
  mon: { open: "09:00", close: "18:00" },
  tue: { open: "09:00", close: "18:00" },
  wed: { open: "09:00", close: "18:00" },
  thu: { open: "09:00", close: "18:00" },
  fri: null,
  sat: { open: "10:00", close: "16:00" },
};

export const DEMO_SLOT_RULES: SlotRules = {
  slotMinutes: 60,
  minNoticeMinutes: 60,
  maxDaysAhead: 14,
  maxOffered: 3,
  fixedDemoSlots: true,
};

const WEEKDAY_KEYS: WeekdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAY_FROM_SHORT: Record<string, WeekdayKey> = {
  Sun: "sun",
  Mon: "mon",
  Tue: "tue",
  Wed: "wed",
  Thu: "thu",
  Fri: "fri",
  Sat: "sat",
};
const AR_MONTH = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

const AR_WEEKDAY: Record<WeekdayKey, string> = {
  sun: "الأحد",
  mon: "الاثنين",
  tue: "الثلاثاء",
  wed: "الأربعاء",
  thu: "الخميس",
  fri: "الجمعة",
  sat: "السبت",
};
const EN_WEEKDAY: Record<WeekdayKey, string> = {
  sun: "Sunday",
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
};

const DUBAI = "Asia/Dubai";

/** Dubai wall-clock instant for a slot, resolved against `at`. Null if the id is unknown. */
export function viewingStartsAt(slotId: string, at: Date): string | null {
  const instant = viewingInstant(slotId, at);
  if (!instant) return null;
  const parts = localParts(instant, DUBAI);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour.padStart(2, "0")}:${parts.minute.padStart(2, "0")}:00+04:00`;
}

/**
 * Reminder time from the instant stored at confirmation.
 * A confirmed slot with no stored time is old data and is not guessed again.
 */
export function formatConfirmedViewingTime(
  viewing: { status?: string | null; startsAt?: string | null } | null | undefined,
  language: "en" | "ar",
): string | null {
  if (!viewing || viewing.status !== "confirmed" || !viewing.startsAt) return null;
  const instant = new Date(viewing.startsAt);
  if (Number.isNaN(instant.getTime())) return null;
  return new Intl.DateTimeFormat(language === "ar" ? "ar-AE-u-nu-latn" : "en-GB", {
    timeZone: DUBAI,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}

function viewingInstant(slotId: string, now: Date): Date | null {
  const absolute = /^slot:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})$/.exec(slotId);
  if (absolute) {
    const hour = Number(absolute[4]);
    const minute = Number(absolute[5]);
    if (hour > 23 || minute > 59) return null;
    return zonedTimeToUtc(Number(absolute[1]), Number(absolute[2]), Number(absolute[3]), hour, minute, DUBAI);
  }
  const relative = /^slot:(tomorrow|sat)_(\d{2})$/.exec(slotId);
  if (!relative) return null;
  const hour = Number(relative[2]);
  if (hour > 23) return null;
  const parts = localParts(now, DUBAI);
  let year = Number(parts.year);
  let month = Number(parts.month);
  let day = Number(parts.day);
  if (relative[1] === "tomorrow") {
    const rolled = new Date(Date.UTC(year, month - 1, day));
    rolled.setUTCDate(rolled.getUTCDate() + 1);
    year = rolled.getUTCFullYear();
    month = rolled.getUTCMonth() + 1;
    day = rolled.getUTCDate();
  } else {
    const index = WEEKDAY_KEYS.indexOf(WEEKDAY_FROM_SHORT[parts.weekday] ?? "sun");
    const delta = (WEEKDAY_KEYS.indexOf("sat") - index + 7) % 7;
    const rolled = new Date(Date.UTC(year, month - 1, day));
    rolled.setUTCDate(rolled.getUTCDate() + delta);
    year = rolled.getUTCFullYear();
    month = rolled.getUTCMonth() + 1;
    day = rolled.getUTCDate();
  }
  return zonedTimeToUtc(year, month, day, hour, 0, DUBAI);
}

export function slotById(id: string, slots: ViewingSlot[] = VIEWING_SLOTS): ViewingSlot | null {
  return slots.find((slot) => slot.id === id) ?? VIEWING_SLOTS.find((slot) => slot.id === id) ?? parseSlotId(id);
}

export function viewingSlotsFor(input: {
  now?: Date;
  timeZone: string;
  hours: BusinessHours;
  rules: SlotRules;
  closedDates?: ClosedDates | null;
}): ViewingSlot[] {
  if (input.rules.fixedDemoSlots) return VIEWING_SLOTS;
  return generateViewingSlots(input);
}

export const MAX_CLOSED_DATES = 60;

/** `YYYY-MM-DD` that is a real calendar day. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function generateViewingSlots(input: {
  now?: Date;
  timeZone: string;
  hours: BusinessHours;
  rules: SlotRules;
  closedDates?: ClosedDates | null;
}): ViewingSlot[] {
  const closed = new Set(input.closedDates?.dates ?? []);
  const now = input.now ?? new Date();
  const slotMinutes = Math.max(15, Math.round(input.rules.slotMinutes || 60));
  const maxOffered = Math.min(3, Math.max(1, Math.round(input.rules.maxOffered || 3)));
  const start = now.getTime() + Math.max(0, input.rules.minNoticeMinutes || 0) * 60_000;
  const horizon = now.getTime() + Math.max(1, input.rules.maxDaysAhead || 14) * 24 * 60 * 60_000;
  const slots: ViewingSlot[] = [];
  let cursor = alignToSlot(start, slotMinutes, input.timeZone);
  const step = slotMinutes * 60_000;
  let guard = 0;
  let lastDay = "";
  while (cursor <= horizon && slots.length < maxOffered && guard < 24 * 60) {
    guard += 1;
    const parts = localParts(new Date(cursor), input.timeZone);
    const day = `${parts.year}-${parts.month}-${parts.day}`;
    if (closed.has(day)) {
      cursor = nextLocalMidnight(cursor, input.timeZone);
      continue;
    }
    if (!isAfterHours(new Date(cursor), input.hours, input.timeZone, input.closedDates)) {
      if (day !== lastDay) {
        slots.push(slotAt(cursor, input.timeZone));
        lastDay = day;
        cursor = nextLocalMidnight(cursor, input.timeZone);
        continue;
      }
    }
    cursor += step;
  }
  return slots;
}

function nextLocalMidnight(ms: number, timeZone: string): number {
  const parts = localParts(new Date(ms), timeZone);
  const rolled = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
  rolled.setUTCDate(rolled.getUTCDate() + 1);
  return zonedTimeToUtc(rolled.getUTCFullYear(), rolled.getUTCMonth() + 1, rolled.getUTCDate(), 0, 0, timeZone).getTime();
}

function alignToSlot(startMs: number, slotMinutes: number, timeZone: string): number {
  const parts = localParts(new Date(startMs), timeZone);
  let minute = Number(parts.minute);
  const hour = Number(parts.hour);
  const remainder = minute % slotMinutes;
  if (remainder !== 0) minute += slotMinutes - remainder;
  let day = Number(parts.day);
  let month = Number(parts.month);
  let year = Number(parts.year);
  let nextHour = hour;
  let nextMinute = minute;
  if (nextMinute >= 60) {
    nextHour += Math.floor(nextMinute / 60);
    nextMinute = nextMinute % 60;
  }
  if (nextHour >= 24) {
    const rolled = new Date(Date.UTC(year, month - 1, day));
    rolled.setUTCDate(rolled.getUTCDate() + Math.floor(nextHour / 24));
    year = rolled.getUTCFullYear();
    month = rolled.getUTCMonth() + 1;
    day = rolled.getUTCDate();
    nextHour = nextHour % 24;
  }
  const instant = zonedTimeToUtc(year, month, day, nextHour, nextMinute, timeZone);
  if (instant.getTime() < startMs) return instant.getTime() + slotMinutes * 60_000;
  return instant.getTime();
}

export interface RamadanHours {
  /** Inclusive YYYY-MM-DD in the workspace timezone. */
  from: string;
  to: string;
  open: string;
  close: string;
}

/** Holidays are closed all day. Ramadan hours replace the weekday schedule inside the range. */
export interface ClosedDates {
  dates?: string[];
  ramadan?: RamadanHours | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseClosedDates(value: unknown): ClosedDates | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as { dates?: unknown; ramadan?: unknown };
  const dates = Array.isArray(raw.dates)
    ? [...new Set(raw.dates.map((item) => (typeof item === "string" ? item.trim() : item)).filter(isCalendarDate))].sort().slice(0, MAX_CLOSED_DATES)
    : [];
  const ramadan = parseRamadan(raw.ramadan);
  if (dates.length === 0 && !ramadan) return null;
  return { ...(dates.length ? { dates } : {}), ...(ramadan ? { ramadan } : {}) };
}

/**
 * True when the instant is outside office hours.
 * A listed holiday is closed all day. Inside a Ramadan range, those hours replace the weekday schedule.
 * A null calendar uses office hours only.
 */
export function isAfterHours(
  now: Date,
  hours: BusinessHours,
  timeZone: string,
  closedDates?: ClosedDates | null,
): boolean {
  const parts = localParts(now, timeZone);
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  if (closedDates?.dates?.includes(date)) return true;
  const ramadan = closedDates?.ramadan;
  if (ramadan && date >= ramadan.from && date <= ramadan.to) {
    const clock = Number(parts.hour) * 60 + Number(parts.minute);
    const open = clockMinutes(ramadan.open);
    const close = clockMinutes(ramadan.close);
    if (open == null || close == null || close <= open) return true;
    return clock < open || clock >= close;
  }
  return !insideHours(now.getTime(), hours, timeZone);
}

export function isWithinBusinessHours(now: Date, hours: BusinessHours, timeZone: string): boolean {
  return insideHours(now.getTime(), hours, timeZone);
}

/** YYYY-MM-DD in `timeZone`. */
export function calendarDate(instant: Date, timeZone: string): string | null {
  if (Number.isNaN(instant.getTime())) return null;
  const parts = localParts(instant, timeZone);
  if (!parts.year || !parts.month || !parts.day) return null;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const QUIET_START_MINUTES = 21 * 60;
const QUIET_END_MINUTES = 8 * 60;
const HOUR_MS = 60 * 60 * 1000;

/** Moves an instant that falls in 21:00–08:00 Asia/Dubai to 08:00. Other instants stay put. */
export function avoidDubaiQuietHours(instant: Date): Date {
  if (Number.isNaN(instant.getTime()) || !dubaiQuietHours(instant)) return instant;
  return shiftOutOfQuietHours(instant) ?? instant;
}

/** True from 21:00 inclusive through 08:00 exclusive, Asia/Dubai. 08:00 itself is a legal send time. */
export function dubaiQuietHours(instant: Date): boolean {
  if (Number.isNaN(instant.getTime())) return false;
  const parts = localParts(instant, DUBAI);
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  if (Number.isNaN(minutes)) return false;
  return minutes >= QUIET_START_MINUTES || minutes < QUIET_END_MINUTES;
}

/**
 * When to send the viewing reminder, measured from confirmation.
 * 09:00 Asia/Dubai on the calendar day before the viewing, when that instant is still after confirmation.
 * If confirmation is already past that clock, use the later of 09:00 on the viewing day and three hours before the viewing.
 * That same-day instant is kept only when it is at least one hour after confirmation and still before the viewing.
 * A result inside 21:00–08:00 Asia/Dubai moves to 08:00. Returns null when no legal instant remains.
 */
export function viewingReminderAt(startsAt: string, confirmedAt: Date = new Date()): Date | null {
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(confirmedAt.getTime())) return null;
  const dayBefore = dayBeforeNineDubai(startsAt);
  if (!dayBefore) return null;
  if (dayBefore.getTime() > confirmedAt.getTime() && dayBefore.getTime() < start.getTime()) return dayBefore;
  const candidate = shiftOutOfQuietHours(sameDayReminder(start));
  if (!candidate || dubaiQuietHours(candidate)) return null;
  if (candidate.getTime() < confirmedAt.getTime() + HOUR_MS) return null;
  if (candidate.getTime() >= start.getTime()) return null;
  return candidate;
}

function sameDayReminder(start: Date): Date | null {
  const viewingDay = calendarDate(start, DUBAI);
  if (!viewingDay) return null;
  const [year, month, day] = viewingDay.split("-").map(Number);
  const morning = zonedTimeToUtc(year, month, day, 9, 0, DUBAI);
  const threeHoursBefore = new Date(start.getTime() - 3 * HOUR_MS);
  return new Date(Math.max(morning.getTime(), threeHoursBefore.getTime()));
}

function shiftOutOfQuietHours(instant: Date | null): Date | null {
  if (!instant || !dubaiQuietHours(instant)) return instant;
  const parts = localParts(instant, DUBAI);
  let year = Number(parts.year);
  let month = Number(parts.month);
  let day = Number(parts.day);
  if (Number(parts.hour) >= 21) {
    const rolled = new Date(Date.UTC(year, month - 1, day));
    rolled.setUTCDate(rolled.getUTCDate() + 1);
    year = rolled.getUTCFullYear();
    month = rolled.getUTCMonth() + 1;
    day = rolled.getUTCDate();
  }
  return zonedTimeToUtc(year, month, day, 8, 0, DUBAI);
}

function dayBeforeNineDubai(startsAt: string): Date | null {
  const instant = new Date(startsAt);
  if (Number.isNaN(instant.getTime())) return null;
  const parts = localParts(instant, DUBAI);
  const rolled = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
  rolled.setUTCDate(rolled.getUTCDate() - 1);
  return zonedTimeToUtc(rolled.getUTCFullYear(), rolled.getUTCMonth() + 1, rolled.getUTCDate(), 9, 0, DUBAI);
}

function parseRamadan(value: unknown): RamadanHours | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Partial<RamadanHours>;
  if (typeof raw.from !== "string" || !ISO_DATE.test(raw.from)) return null;
  if (typeof raw.to !== "string" || !ISO_DATE.test(raw.to)) return null;
  if (typeof raw.open !== "string" || typeof raw.close !== "string") return null;
  if (raw.to < raw.from) return null;
  return { from: raw.from, to: raw.to, open: raw.open, close: raw.close };
}

function insideHours(ms: number, hours: BusinessHours, timeZone: string): boolean {
  const parts = localParts(new Date(ms), timeZone);
  const key = WEEKDAY_FROM_SHORT[parts.weekday] ?? "sun";
  const day = hours[key];
  if (!day?.open || !day.close) return false;
  const clock = Number(parts.hour) * 60 + Number(parts.minute);
  const open = clockMinutes(day.open);
  const close = clockMinutes(day.close);
  if (open == null || close == null || close <= open) return false;
  return clock >= open && clock < close;
}

function slotAt(ms: number, timeZone: string): ViewingSlot {
  const parts = localParts(new Date(ms), timeZone);
  const key = WEEKDAY_FROM_SHORT[parts.weekday] ?? "sun";
  const hh = parts.hour.padStart(2, "0");
  const mm = parts.minute.padStart(2, "0");
  const id = `slot:${parts.year}${parts.month}${parts.day}T${hh}${mm}`;
  const day = Number(parts.day);
  const month = Number(parts.month);
  const titleEn = `${EN_WEEKDAY[key].slice(0, 3)} ${day} ${monthShort(month)} ${hh}:${mm}`;
  const titleAr = `${AR_WEEKDAY[key]} ${day} ${AR_MONTH[month - 1] ?? ""} ${hh}:${mm}`;
  return {
    id,
    titleEn,
    titleAr,
    labelEn: `${EN_WEEKDAY[key]} ${day} ${monthShort(month)} at ${hh}:${mm}`,
    labelAr: `${AR_WEEKDAY[key]} ${day} ${AR_MONTH[month - 1] ?? ""} الساعة ${hh}:${mm}`,
  };
}

function parseSlotId(id: string): ViewingSlot | null {
  const match = /^slot:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})$/.exec(id);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const weekday = WEEKDAY_KEYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  return {
    id,
    titleEn: `${EN_WEEKDAY[weekday].slice(0, 3)} ${day} ${monthShort(month)} ${hh}:${mm}`,
    titleAr: `${AR_WEEKDAY[weekday]} ${day} ${AR_MONTH[month - 1] ?? ""} ${hh}:${mm}`,
    labelEn: `${EN_WEEKDAY[weekday]} ${day} ${monthShort(month)} at ${hh}:${mm}`,
    labelAr: `${AR_WEEKDAY[weekday]} ${day} ${AR_MONTH[month - 1] ?? ""} الساعة ${hh}:${mm}`,
  };
}

function monthShort(month: number): string {
  return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][month - 1] ?? "";
}

function clockMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

function localParts(date: Date, timeZone: string): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  weekday: string;
} {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const bag: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) bag[part.type] = part.value;
  if (bag.hour === "24") bag.hour = "00";
  return {
    year: bag.year,
    month: bag.month,
    day: bag.day,
    hour: bag.hour,
    minute: bag.minute,
    weekday: bag.weekday,
  };
}

function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute);
  const offset = tzOffsetMinutes(new Date(utcGuess), timeZone);
  let instant = utcGuess - offset * 60_000;
  const offset2 = tzOffsetMinutes(new Date(instant), timeZone);
  if (offset2 !== offset) instant = utcGuess - offset2 * 60_000;
  return new Date(instant);
}

function tzOffsetMinutes(date: Date, timeZone: string): number {
  const parts = localParts(date, timeZone);
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  const utc = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes());
  return Math.round((asUtc - utc) / 60_000);
}
