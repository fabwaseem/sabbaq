import { describe, expect, it } from "vitest";
import { AGENT_REPORT_NOTE, agentReplyCsv, agentReplyReport, parseAgentReportSource, type OutcomeLead } from "../src";

const MIN = 60 * 1000;
const START = new Date("2026-10-08T06:00:00Z");

function lead(patch: Partial<OutcomeLead> = {}): OutcomeLead {
  return {
    status: "handed_off",
    channel: "whatsapp",
    isTest: false,
    createdAt: START,
    firstInboundAt: START,
    firstReplyAt: new Date(START.getTime() + 2 * MIN),
    handedOffAt: null,
    agentAckAt: null,
    slaAlerted: false,
    viewingRequested: false,
    viewingConfirmed: false,
    handoffReason: null,
    agentId: "layla",
    agentName: "Layla",
    source: null,
    ...patch,
  };
}

describe("agent reply report", () => {
  it("counts median and p90 on answers, and rates on every clocked lead", () => {
    const report = agentReplyReport(
      [
        lead({ firstReplyAt: new Date(START.getTime() + MIN) }),
        lead({ firstReplyAt: new Date(START.getTime() + 2 * MIN) }),
        lead({ firstReplyAt: new Date(START.getTime() + 10 * MIN) }),
        lead({ firstReplyAt: new Date(START.getTime() + 5 * 60 * MIN) }),
        lead({ firstReplyAt: null }),
        lead({
          agentId: "omar",
          agentName: "Omar",
          source: "bayut",
          contactStartedAt: START,
          firstInboundAt: null,
          firstReplyAt: new Date(START.getTime() + 30 * MIN),
        }),
        lead({ agentId: null, agentName: null, firstReplyAt: new Date(START.getTime() + 30_000) }),
        lead({
          agentId: "noor",
          agentName: "Noor",
          createdAt: START,
          firstInboundAt: null,
          firstReplyAt: null,
          contactStartedAt: null,
        }),
        lead({ isTest: true, firstReplyAt: new Date(START.getTime() + 1) }),
        lead({ systemThread: true }),
      ],
      { from: new Date("2026-10-01T00:00:00Z"), to: new Date("2026-10-31T23:59:59.999Z"), source: "all" },
    );
    const layla = report.agents.find((row) => row.agentId === "layla");
    const omar = report.agents.find((row) => row.agentId === "omar");
    const open = report.agents.find((row) => row.agentId === "");
    expect(layla).toMatchObject({
      leads: 5,
      replied: 4,
      clocked: 5,
      medianFirstReplyMs: 6 * MIN,
      p90FirstReplyMs: 5 * 60 * MIN,
      underFiveMinPct: 40,
      withinFourHoursPct: 60,
      responseRatePct: 80,
    });
    expect(omar).toMatchObject({ leads: 1, replied: 1, withinFourHoursPct: 100 });
    expect(open).toMatchObject({ agentName: "Unassigned", leads: 1, underFiveMinPct: 100 });
    const noor = report.agents.find((row) => row.agentId === "noor");
    expect(noor).toMatchObject({ leads: 1, clocked: 0, replied: 0, underFiveMinPct: null, responseRatePct: null });
    expect(report.agents.map((row) => row.agentId)).toEqual(["layla", "noor", "omar", ""]);
    expect(report.totals).toMatchObject({
      agentName: "Total",
      leads: 8,
      replied: 6,
      clocked: 7,
      underFiveMinPct: (3 / 7) * 100,
      responseRatePct: (6 / 7) * 100,
    });
    expect(report.note).toBe(AGENT_REPORT_NOTE);
    const csv = agentReplyCsv(report);
    expect(csv).toContain("Sabbaq's own figures");
    expect(csv).toContain("not Bayut Responsive Broker scoring");
    expect(csv).toContain("not a Property Finder SuperAgent score");
    expect(csv.endsWith("\n")).toBe(true);
  });

  it("filters WhatsApp apart from portal email, and a portal apart from the rest", () => {
    const leads = [
      lead(),
      lead({ source: "property_finder", contactStartedAt: START }),
      lead({ source: "dubizzle", agentId: "nora", agentName: "Nora", contactStartedAt: START }),
      lead({ channel: "simulator", agentId: "sim", agentName: "Sim" }),
    ];
    const whatsapp = agentReplyReport(leads, { from: null, to: null, source: "whatsapp" });
    expect(whatsapp.agents.map((row) => row.agentId)).toEqual(["layla"]);
    expect(whatsapp.totals.leads).toBe(1);
    const dubizzle = agentReplyReport(leads, { from: null, to: null, source: "dubizzle" });
    expect(dubizzle.agents.map((row) => row.agentName)).toEqual(["Nora"]);
    const all = agentReplyReport(leads, { from: null, to: null, source: "all" });
    expect(all.totals.leads).toBe(4);
    expect(parseAgentReportSource("bayut")).toBe("bayut");
    expect(parseAgentReportSource("")).toBe("all");
    expect(parseAgentReportSource("email")).toBeNull();
  });

  it("drops a lead whose contact start is outside the range", () => {
    const report = agentReplyReport(
      [lead({ contactStartedAt: new Date("2026-10-02T00:00:00Z"), firstInboundAt: new Date("2026-10-20T00:00:00Z") })],
      { from: new Date("2026-10-10T00:00:00.000Z"), to: new Date("2026-10-31T23:59:59.999Z"), source: "all" },
    );
    expect(report.totals.leads).toBe(0);
    expect(report.totals.medianFirstReplyMs).toBeNull();
    expect(report.totals.underFiveMinPct).toBeNull();
  });
});
