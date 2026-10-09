import { describe, expect, it } from "vitest";
import { leadsCsv, selectLeadExport, type LeadExportRecord } from "../src";

function row(patch: Partial<LeadExportRecord> = {}): LeadExportRecord {
  return {
    id: "lead-1",
    createdAt: new Date("2026-10-08T06:00:00Z"),
    firstInboundAt: new Date("2026-10-08T06:00:00Z"),
    firstReplyAt: null,
    phone: "+971501112233",
    name: "Layla",
    language: "en",
    status: "new",
    channel: "whatsapp",
    agentId: "agent-1",
    agentName: "Omar",
    area: "JVC",
    intent: "buy",
    budgetMinAed: null,
    budgetMaxAed: 1200000,
    bedrooms: 2,
    isTest: false,
    ...patch,
  };
}

const open = { from: null, to: null, status: null, unassignedOnly: false, agentId: null };

describe("lead csv export", () => {
  it("prefixes cells that start with = + - @", () => {
    const csv = leadsCsv([
      row({ phone: "+971501112233", name: "=cmd|'/C calc'!A0", agentName: "@Omar", area: "-JVC" }),
    ]);
    expect(csv).toContain("'+971501112233");
    expect(csv).toContain("'=cmd|'/C calc'!A0");
    expect(csv).toContain("'@Omar");
    expect(csv).toContain("'-JVC");
    expect(csv).not.toMatch(/(^|,)=cmd/);
  });

  it("filters by date, status, and assigned agent", () => {
    const rows = [
      row({ id: "a", status: "new", agentId: "layla" }),
      row({
        id: "b",
        status: "lost",
        agentId: null,
        agentName: null,
        firstInboundAt: new Date("2026-10-01T00:00:00Z"),
        createdAt: new Date("2026-10-01T00:00:00Z"),
      }),
      row({ id: "c", status: "handed_off", agentId: "omar" }),
    ];
    expect(selectLeadExport(rows, { ...open, status: "lost" }).map((item) => item.id)).toEqual(["b"]);
    expect(selectLeadExport(rows, { ...open, unassignedOnly: true }).map((item) => item.id)).toEqual(["b"]);
    expect(selectLeadExport(rows, { ...open, agentId: "omar" }).map((item) => item.id)).toEqual(["c"]);
    expect(
      selectLeadExport(rows, {
        ...open,
        from: new Date("2026-10-08T00:00:00Z"),
        to: new Date("2026-10-08T23:59:59.999Z"),
      }).map((item) => item.id),
    ).toEqual(["a", "c"]);
  });
});
