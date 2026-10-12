import { isoWeekOf, isoWeekWindow, type WeeklyClientReport } from "./metrics";

/** pg-boss queue for the Monday client report. */
export const WEEKLY_REPORT_QUEUE = "weekly-report";
/** 09:00 every Monday. The caller passes `tz: "Asia/Dubai"`. */
export const WEEKLY_REPORT_CRON = "0 9 * * 1";
/** ReportSend actor for the automatic send. One row per workspace, week, and recipient. */
export const WEEKLY_REPORT_ACTOR = "scheduler";

/** The ISO week that ended before `now`. Monday morning reports the week that just finished. */
export function previousIsoWeek(now: Date, timeZone = "Asia/Dubai"): string {
  return isoWeekOf(new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000), timeZone);
}

/**
 * True when `week` begins at or after go-live, so the report covers a full week the workspace was live.
 * A go-live on Tuesday skips that week. The next Monday is the first one that qualifies.
 */
export function fullWeekAfterGoLive(liveSince: Date | null | undefined, week: string, timeZone = "Asia/Dubai"): boolean {
  if (!(liveSince instanceof Date) || Number.isNaN(liveSince.getTime())) return false;
  const window = isoWeekWindow(week, timeZone);
  if (!window) return false;
  return window.from.getTime() >= liveSince.getTime();
}

type Count = { numerator?: number } | undefined;
type Median = { numerator?: number | null; unanswered?: boolean } | undefined;

/** Subject and body for the client weekly email. Missing figures read as zero. */
export function weeklyReportMail(report: Partial<WeeklyClientReport> | null | undefined, locale: "en" | "ar" = "en"): { subject: string; text: string } {
  const week = report?.week?.trim() || "current";
  const leads = countOf(report?.leads);
  const median = medianLabel(report?.medianFirstReply, locale);
  const under = `${Math.round(report?.underFiveMinPct ?? 0)}%`;
  const handoffs = countOf(report?.handoffs);
  const requested = countOf(report?.viewingsRequested);
  const confirmed = countOf(report?.viewingsConfirmed);
  const recovered = countOf(report?.recovered);
  if (locale === "ar") {
    return {
      subject: `التقرير الأسبوعي ${week}`,
      text: [
        `التقرير الأسبوعي ${week}`,
        `العملاء: ${leads}`,
        `وسيط أول رد: ${median}`,
        `خلال 5 دقائق: ${under}`,
        `التحويلات: ${handoffs}`,
        `المعاينات: ${requested} طُلبت، ${confirmed} تأكدت`,
        `عملاء استُردوا: ${recovered}`,
      ].join("\n"),
    };
  }
  return {
    subject: `Weekly report ${week}`,
    text: [
      `Weekly report ${week}`,
      `Leads: ${leads}`,
      `Median first reply: ${median}`,
      `Under 5 minutes: ${under}`,
      `Handoffs: ${handoffs}`,
      `Viewings: ${requested} requested, ${confirmed} confirmed`,
      `Recovered leads: ${recovered}`,
    ].join("\n"),
  };
}

function countOf(count: Count): number {
  const value = count?.numerator;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function medianLabel(median: Median, locale: "en" | "ar"): string {
  if (!median || median.unanswered || median.numerator == null || !Number.isFinite(median.numerator)) {
    return locale === "ar" ? "بلا رد" : "No reply";
  }
  const minutes = median.numerator / 60_000;
  if (minutes >= 1) {
    const rounded = Math.round(minutes);
    return locale === "ar" ? `${rounded} دقيقة` : `${rounded} min`;
  }
  const seconds = Math.max(1, Math.round(median.numerator / 1000));
  return locale === "ar" ? `${seconds} ثانية` : `${seconds} sec`;
}
