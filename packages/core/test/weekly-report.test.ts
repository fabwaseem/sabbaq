import { describe, expect, it } from "vitest";
import {
  SPEED_LABEL_APPROVED,
  SPEED_LABEL_FIRST_REPLY,
  isoWeekOf,
  isoWeekWindow,
  outcomeReport,
  selectOutcomeLeads,
  weeklyClientReport,
  weeklyReportCsv,
  type OutcomeQuery,
  type WeeklyLead,
} from "../src";

function lead(patch: Partial<WeeklyLead> = {}): WeeklyLead {
  return {
    status: "handed_off",
    channel: "whatsapp",
    isTest: false,
    createdAt: new Date("2026-10-05T06:00:00Z"),
    firstInboundAt: new Date("2026-10-05T06:00:00Z"),
    firstReplyAt: new Date("2026-10-05T06:04:00Z"),
    handedOffAt: new Date("2026-10-05T06:05:00Z"),
    agentAckAt: new Date("2026-10-05T06:08:00Z"),
    slaAlerted: false,
    viewingRequested: true,
    viewingConfirmed: false,
    handoffReason: "qualified",
    agentId: "layla",
    agentName: "Layla",
    afterHours: false,
    qualified: true,
    optedOut: false,
    ...patch,
  };
}

describe("weekly client report", () => {
  it("uses Dubai Monday-to-Sunday bounds and rejects a week the year does not have", () => {
    const window = isoWeekWindow("2026-W41", "Asia/Dubai");
    expect(window?.week).toBe("2026-W41");
    expect(window?.from.toISOString()).toBe("2026-10-04T20:00:00.000Z");
    expect(window?.to.toISOString()).toBe("2026-10-11T19:59:59.999Z");
    expect(isoWeekOf(new Date("2026-10-05T06:00:00Z"), "Asia/Dubai")).toBe("2026-W41");
    expect(isoWeekOf(new Date("2026-10-11T19:59:59.999Z"), "Asia/Dubai")).toBe("2026-W41");
    expect(isoWeekOf(new Date("2026-10-11T20:00:00.000Z"), "Asia/Dubai")).toBe("2026-W42");
    expect(isoWeekWindow("2026-W54", "Asia/Dubai")).toBeNull();
    expect(isoWeekWindow("2026-41", "Asia/Dubai")).toBeNull();
  });

  it("matches outcomeReport for the same window", () => {
    const window = isoWeekWindow("2026-W41", "Asia/Dubai");
    if (!window) throw new Error("week");
    const leads = [
      lead(),
      lead({
        firstInboundAt: new Date("2026-10-06T06:00:00Z"),
        createdAt: new Date("2026-10-06T06:00:00Z"),
        firstReplyAt: new Date("2026-10-06T06:01:00Z"),
        viewingConfirmed: true,
        afterHours: true,
        optedOut: true,
      }),
      lead({
        firstInboundAt: new Date("2026-10-07T06:00:00Z"),
        createdAt: new Date("2026-10-07T06:00:00Z"),
        firstReplyAt: null,
        handedOffAt: null,
        viewingRequested: false,
        qualified: false,
        status: "new",
      }),
      lead({
        firstInboundAt: new Date("2026-10-11T20:00:00.000Z"),
        createdAt: new Date("2026-10-11T20:00:00.000Z"),
        qualified: true,
      }),
      lead({ isTest: true, qualified: true, optedOut: true, afterHours: true }),
      lead({ systemThread: true }),
    ];
    const query: OutcomeQuery = {
      from: window.from,
      to: window.to,
      phase: "all",
      channel: "all",
      liveSince: null,
      timeZone: "Asia/Dubai",
      now: new Date("2026-10-20T00:00:00Z"),
    };
    const outcome = outcomeReport(leads, query);
    const weekly = weeklyClientReport(leads, { ...query, week: window.week }, { shadowMode: false, conversationsThisMonth: 12 });
    const selected = selectOutcomeLeads(leads, query);
    expect(weekly.leads.numerator).toBe(outcome.leads);
    expect(weekly.leads.denominator).toBe(outcome.leads);
    expect(weekly.replied.numerator).toBe(outcome.replied);
    expect(weekly.medianFirstReply.numerator).toBe(outcome.medianFirstReplyMs);
    expect(weekly.medianFirstReply.unanswered).toBe(outcome.medianIsUnanswered);
    expect(weekly.underFiveMinPct).toBe(outcome.answeredUnderFiveMinPct);
    expect(weekly.underFiveMin.denominator).toBe(weekly.medianFirstReply.denominator);
    const underFivePct =
      weekly.underFiveMin.denominator === 0
        ? 0
        : (weekly.underFiveMin.numerator / weekly.underFiveMin.denominator) * 100;
    expect(underFivePct).toBe(outcome.answeredUnderFiveMinPct);
    expect(weekly.viewingsRequested.numerator).toBe(outcome.viewingsRequested);
    expect(weekly.viewingsConfirmed.numerator).toBe(outcome.viewingsConfirmed);
    expect(weekly.leaked.numerator).toBe(outcome.leaked);
    expect(weekly.leakagePct).toBe(outcome.leakagePct);
    expect(weekly.handoffs.numerator).toBe(selected.filter((row) => row.handedOffAt).length);
    expect(weekly.afterHoursLeads).toEqual({ numerator: 1, denominator: outcome.leads });
    expect(weekly.qualified).toEqual({ numerator: 2, denominator: outcome.leads });
    expect(weekly.optedOut).toEqual({ numerator: 1, denominator: outcome.leads });
    expect(weekly.leads.numerator).toBe(3);
    expect(weekly.speedLabel).toBe(SPEED_LABEL_FIRST_REPLY);
    expect(weekly.conversationsThisMonth).toBe(12);
  });

  it("labels speed as time to approved reply in shadow mode without changing the median", () => {
    const window = isoWeekWindow("2026-W41", "Asia/Dubai");
    if (!window) throw new Error("week");
    const leads = [lead(), lead({ firstReplyAt: new Date("2026-10-05T06:20:00Z"), qualified: false })];
    const query: OutcomeQuery = {
      from: window.from,
      to: window.to,
      phase: "all",
      channel: "all",
      liveSince: null,
      timeZone: "Asia/Dubai",
    };
    const plain = weeklyClientReport(leads, { ...query, week: window.week }, { shadowMode: false, conversationsThisMonth: 301 });
    const shadow = weeklyClientReport(leads, { ...query, week: window.week }, { shadowMode: true, conversationsThisMonth: 301 });
    expect(shadow.speedLabel).toBe(SPEED_LABEL_APPROVED);
    expect(shadow.medianFirstReply).toEqual(plain.medianFirstReply);
    expect(shadow.conversationsThisMonth).toBe(301);
    expect(outcomeReport(leads, query).medianFirstReplyMs).toBe(shadow.medianFirstReply.numerator);
    const csv = weeklyReportCsv(shadow);
    expect(csv).toContain("time to approved reply");
    expect(csv.split("\n")[0]).toBe("metric,numerator,denominator");
    expect(csv).toContain("conversations_this_month,301,");
  });
});
