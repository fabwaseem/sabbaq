import { describe, expect, it } from "vitest";
import { deskMetrics, inclusiveRangeDays, leakageAed, leadsPerMonth, recoveredMonthlyAed, strictMedian, type LeadTiming } from "../src";

const now = new Date("2026-10-09T12:00:00Z");
const inbound = new Date("2026-10-01T12:00:00Z");

function timing(patch: Partial<LeadTiming> = {}): LeadTiming {
  return {
    status: "new",
    firstInboundAt: inbound,
    firstReplyAt: null,
    viewingBooked: false,
    ...patch,
  };
}

describe("lead leak math", () => {
  it("counts 3 leaked leads out of 10 as 30% leakage, not 50%", () => {
    const leads: LeadTiming[] = [
      ...Array.from({ length: 3 }, () => timing()),
      ...Array.from({ length: 2 }, () =>
        timing({
          status: "handed_off",
          firstReplyAt: new Date(inbound.getTime() + 2 * 60 * 60_000),
        }),
      ),
      ...Array.from({ length: 5 }, () =>
        timing({
          status: "handed_off",
          firstReplyAt: new Date(inbound.getTime() + 60_000),
        }),
      ),
    ];
    const report = deskMetrics(leads, now);
    expect(report.leads).toBe(10);
    expect(report.leaked).toBe(3);
    expect(report.replied).toBe(7);
    expect(report.noReplyPct).toBe(30);
    expect(report.slowPct).toBe(20);
    expect(report.noReplyPct + report.slowPct).toBe(50);
    expect(report.leakagePct).toBe(30);
    expect(report.leakagePct).not.toBe(report.noReplyPct + report.slowPct);
  });

  it("does not count a no-reply as a slow reply, and waits out the 72-hour window", () => {
    const fresh = timing({ firstInboundAt: new Date(now.getTime() - 60 * 60_000) });
    const late = timing({
      status: "handed_off",
      firstReplyAt: new Date(inbound.getTime() + 73 * 60 * 60_000),
    });
    const report = deskMetrics([fresh, late, timing({ firstReplyAt: new Date(inbound.getTime() + 30_000) })], now);
    expect(report.leaked).toBe(1);
    expect(report.noReplyPct).toBeCloseTo(100 / 3);
    expect(report.slowPct).toBeCloseTo(100 / 3);
    expect(report.replied).toBe(2);
  });

  it("uses the higher middle reply and treats an unanswered lead as the slowest", () => {
    expect(strictMedian([60_000, 120_000, 180_000, 240_000])).toEqual({ ms: 180_000, unanswered: false });
    const replies = [1, 2, 3, 4].map((minutes) =>
      timing({
        status: "handed_off",
        firstReplyAt: new Date(inbound.getTime() + minutes * 60_000),
      }),
    );
    expect(deskMetrics(replies, now).medianFirstReplyMs).toBe(3 * 60_000);

    const mixed = deskMetrics(
      [
        timing({ status: "handed_off", firstReplyAt: new Date(inbound.getTime() + 60_000) }),
        timing({ status: "handed_off", firstReplyAt: new Date(inbound.getTime() + 2 * 60_000) }),
        timing(),
        timing(),
      ],
      now,
    );
    expect(mixed.medianFirstReplyMs).toBeNull();
    expect(mixed.medianIsUnanswered).toBe(true);
  });

  it("returns no AED figure until a positive cost per lead is provided", () => {
    expect(leakageAed(10, 30, null)).toBeNull();
    expect(leakageAed(10, 30, 0)).toBeNull();
    expect(leakageAed(10, 30, 60)).toBe(180);
  });

  it("compares recovered AED on a monthly rate", () => {
    const from = new Date("2026-10-01T00:00:00.000Z");
    const to = new Date("2026-10-10T23:59:59.999Z");
    expect(inclusiveRangeDays(from, to)).toBe(10);
    expect(inclusiveRangeDays(from, new Date("2026-10-01T23:59:59.999Z"))).toBe(1);
    expect(leadsPerMonth(10, 10)).toBe(30);
    const recovered = recoveredMonthlyAed({
      beforeLeadsPerMonth: 600,
      beforeUnansweredPct: 19,
      afterLeads: 10,
      afterLeakagePct: 30,
      rangeDays: 10,
      costPerLeadAed: 60,
    });
    const rawWindow = leakageAed(10, 30, 60);
    expect(recovered).toBe(600 * 0.19 * 60 - 30 * 0.3 * 60);
    expect(recovered).not.toBe((leakageAed(600, 19, 60) ?? 0) - (rawWindow ?? 0));
    expect(recoveredMonthlyAed({
      beforeLeadsPerMonth: 600,
      beforeUnansweredPct: 19,
      afterLeads: 10,
      afterLeakagePct: 30,
      rangeDays: 10,
      costPerLeadAed: null,
    })).toBeNull();
    expect(recoveredMonthlyAed({
      beforeLeadsPerMonth: null,
      beforeUnansweredPct: 19,
      afterLeads: 10,
      afterLeakagePct: 30,
      rangeDays: 10,
      costPerLeadAed: 60,
    })).toBeNull();
  });

  it("measures first contact from email receipt when the lead has not written on WhatsApp", () => {
    const received = new Date("2026-10-09T10:00:00.000Z");
    const replied = new Date(received.getTime() + 4 * 60_000);
    const report = deskMetrics(
      [
        timing({
          firstInboundAt: null,
          contactStartedAt: received,
          firstReplyAt: replied,
          status: "qualifying",
        }),
      ],
      new Date(received.getTime() + 60 * 60_000),
    );
    expect(report.replied).toBe(1);
    expect(report.medianFirstReplyMs).toBe(4 * 60_000);
    expect(report.leaked).toBe(0);
    expect(report.answeredUnderFiveMinPct).toBe(100);
  });
});
