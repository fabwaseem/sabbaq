import { describe, expect, it } from "vitest";
import { isoWeekOf, weeklyClientReport, type OutcomeLead } from "../src/messaging/metrics";
import { fullWeekAfterGoLive, previousIsoWeek, weeklyReportMail } from "../src/messaging/weekly-mail";

describe("weekly report mail", () => {
  it("waits for a full week after go-live", () => {
    const week = "2026-W41";
    const monday = new Date("2026-10-04T20:00:00.000Z");
    expect(fullWeekAfterGoLive(monday, week, "Asia/Dubai")).toBe(true);
    expect(fullWeekAfterGoLive(new Date(monday.getTime() + 1), week, "Asia/Dubai")).toBe(false);
    expect(fullWeekAfterGoLive(new Date("2026-10-01T00:00:00.000Z"), week, "Asia/Dubai")).toBe(true);
    expect(fullWeekAfterGoLive(new Date("2026-10-07T08:00:00.000Z"), week, "Asia/Dubai")).toBe(false);
    expect(fullWeekAfterGoLive(null, week, "Asia/Dubai")).toBe(false);
    expect(fullWeekAfterGoLive(monday, "not-a-week", "Asia/Dubai")).toBe(false);
  });

  it("names the week that ended, in Dubai", () => {
    const mondayMorning = new Date("2026-10-12T05:00:00Z");
    const previous = previousIsoWeek(mondayMorning, "Asia/Dubai");
    expect(previous).toBe(isoWeekOf(new Date("2026-10-05T05:00:00Z"), "Asia/Dubai"));
    expect(previous).not.toBe(isoWeekOf(mondayMorning, "Asia/Dubai"));
  });

  it("writes the client figures in English and Arabic", () => {
    const report = {
      week: "2026-W41",
      leads: { numerator: 12, denominator: 12 },
      medianFirstReply: { numerator: 4 * 60_000, denominator: 10, unanswered: false },
      underFiveMinPct: 40,
      handoffs: { numerator: 3, denominator: 12 },
      viewingsRequested: { numerator: 2, denominator: 12 },
      viewingsConfirmed: { numerator: 1, denominator: 12 },
      recovered: { numerator: 9, denominator: 12 },
    };
    const en = weeklyReportMail(report, "en");
    expect(en.subject).toBe("Weekly report 2026-W41");
    expect(en.text).toContain("Leads: 12");
    expect(en.text).toContain("Median first reply: 4 min");
    expect(en.text).toContain("Under 5 minutes: 40%");
    expect(en.text).toContain("Handoffs: 3");
    expect(en.text).toContain("Viewings: 2 requested, 1 confirmed");
    expect(en.text).toContain("Recovered leads: 9");
    expect(en.text).not.toBe(en.subject);

    const ar = weeklyReportMail(report, "ar");
    expect(ar.subject).toBe("التقرير الأسبوعي 2026-W41");
    expect(ar.text).toContain("العملاء: 12");
    expect(ar.text).toContain("وسيط أول رد: 4 دقيقة");
    expect(ar.text).toContain("خلال 5 دقائق: 40%");
    expect(ar.text).toContain("التحويلات: 3");
    expect(ar.text).toContain("المعاينات: 2 طُلبت، 1 تأكدت");
    expect(ar.text).toContain("عملاء استُردوا: 9");
    expect(ar.text).not.toBe(ar.subject);
    expect(weeklyReportMail({ week: "2026-W41", medianFirstReply: { numerator: null, denominator: 0, unanswered: true } }, "en").text).toContain(
      "Median first reply: No reply",
    );
  });

  it("counts a lead answered inside 72 hours as recovered", () => {
    const start = new Date("2026-10-05T08:00:00Z");
    const lead = (hours: number | null): OutcomeLead & { afterHours: boolean; qualified: boolean; optedOut: boolean } => ({
      status: "qualifying",
      channel: "whatsapp",
      isTest: false,
      createdAt: start,
      firstInboundAt: start,
      firstReplyAt: hours == null ? null : new Date(start.getTime() + hours * 60 * 60 * 1000),
      handedOffAt: null,
      agentAckAt: null,
      slaAlerted: false,
      viewingRequested: false,
      viewingConfirmed: false,
      handoffReason: null,
      agentId: null,
      agentName: null,
      afterHours: false,
      qualified: false,
      optedOut: false,
    });
    const report = weeklyClientReport(
      [lead(1), lead(80), lead(null)],
      {
        week: "2026-W41",
        from: new Date("2026-10-05T00:00:00Z"),
        to: new Date("2026-10-11T23:59:59Z"),
        phase: "all",
        channel: "all",
        liveSince: null,
        timeZone: "Asia/Dubai",
        now: new Date("2026-10-20T00:00:00Z"),
      },
      { shadowMode: false, conversationsThisMonth: 3 },
    );
    expect(report.recovered.numerator).toBe(1);
    expect(report.leaked.numerator).toBe(2);
  });
});
