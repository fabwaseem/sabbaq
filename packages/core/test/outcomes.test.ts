import { describe, expect, it } from "vitest";
import { defaultMetricsChannel, leadLeakCsv, outcomeReport, type OutcomeLead, type OutcomeQuery } from "../src";

function lead(patch: Partial<OutcomeLead> = {}): OutcomeLead {
  return {
    status: "handed_off",
    channel: "whatsapp",
    isTest: false,
    createdAt: new Date("2026-10-08T06:00:00Z"),
    firstInboundAt: new Date("2026-10-08T06:00:00Z"),
    firstReplyAt: new Date("2026-10-08T06:01:00Z"),
    handedOffAt: new Date("2026-10-08T06:02:00Z"),
    agentAckAt: new Date("2026-10-08T06:06:00Z"),
    slaAlerted: false,
    viewingRequested: true,
    viewingConfirmed: false,
    handoffReason: "qualified",
    agentId: "layla",
    agentName: "Layla",
    ...patch,
  };
}

const query: OutcomeQuery = {
  from: null,
  to: null,
  phase: "all",
  channel: "all",
  liveSince: new Date("2026-10-08T08:00:00Z"),
  timeZone: "Asia/Dubai",
};

describe("outcome report", () => {
  it("leaves system threads out of the report", () => {
    const report = outcomeReport(
      [lead({ systemThread: true, status: "new" }), lead({ firstInboundAt: new Date("2026-10-08T09:00:00Z") })],
      query,
    );
    expect(report.leads).toBe(1);
  });

  it("defaults non-demo workspaces to WhatsApp and keeps the demo on every channel", () => {
    expect(defaultMetricsChannel("demo")).toBe("all");
    expect(defaultMetricsChannel("palm")).toBe("whatsapp");
  });

  it("measures pickup, viewings, SLA alerts, reasons, agents, and days", () => {
    const report = outcomeReport(
      [
        lead(),
        lead({
          channel: "simulator",
          isTest: true,
          slaAlerted: true,
          viewingConfirmed: true,
          handoffReason: "human",
        }),
        lead({
          firstInboundAt: new Date("2026-10-07T06:00:00Z"),
          createdAt: new Date("2026-10-07T06:00:00Z"),
          firstReplyAt: null,
          handedOffAt: null,
          agentAckAt: null,
          viewingRequested: false,
          handoffReason: null,
          agentId: null,
          agentName: null,
          status: "new",
          slaAlerted: true,
        }),
      ],
      { ...query, channel: "whatsapp", from: new Date("2026-10-08T00:00:00Z"), to: new Date("2026-10-08T23:59:59Z") },
    );
    expect(report.leads).toBe(1);
    expect(report.medianPickupMs).toBe(4 * 60_000);
    expect(report.viewingsRequested).toBe(1);
    expect(report.viewingsConfirmed).toBe(0);
    expect(report.slaAlerts).toBe(0);
    expect(report.handoffReasons).toEqual({ qualified: 1 });
    expect(report.agents[0]).toMatchObject({ agentId: "layla", agentName: "Layla", leads: 1 });
    expect(report.days[0].day).toBe("2026-10-08");
    expect(leadLeakCsv(report)).toContain("median_pickup_ms,240000");
    expect(leadLeakCsv(report)).toContain("Layla");
  });

  it("splits shadow and live on liveSince and drops test conversations", () => {
    const rows = [
      lead({ firstInboundAt: new Date("2026-10-08T07:00:00Z"), isTest: true }),
      lead({ firstInboundAt: new Date("2026-10-08T07:30:00Z"), status: "new" }),
      lead({ firstInboundAt: new Date("2026-10-08T09:00:00Z"), viewingConfirmed: true, status: "viewing_booked" }),
    ];
    expect(outcomeReport(rows, { ...query, phase: "shadow" }).leads).toBe(1);
    const live = outcomeReport(rows, { ...query, phase: "live" });
    expect(live.leads).toBe(1);
    expect(live.viewingsConfirmed).toBe(1);
    expect(outcomeReport(rows, { ...query, phase: "live", liveSince: null }).leads).toBe(0);
  });
});
