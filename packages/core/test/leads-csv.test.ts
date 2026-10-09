import { describe, expect, it } from "vitest";
import { csvSafeCell, LEAD_EXPORT_CAP, leadExportWhere, leadsCsv, selectLeadExport, type LeadExportRecord } from "../src";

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
  it("prefixes cells that start with = + - @, tab, or carriage return", () => {
    const csv = leadsCsv([
      row({ phone: "+971501112233", name: "=cmd|'/C calc'!A0", agentName: "@Omar", area: "-JVC" }),
    ]);
    expect(csv).toContain(",+971501112233,");
    expect(csv).not.toContain("'+971501112233");
    expect(csv).toContain("'=cmd|'/C calc'!A0");
    expect(csv).toContain("'@Omar");
    expect(csv).toContain("'-JVC");
    expect(csv).not.toMatch(/(^|,)=cmd/);
    expect(csvSafeCell("\t=cmd")).toBe("'\t=cmd");
    expect(csvSafeCell("\r=cmd")).toBe("\"'\r=cmd\"");
  });

  it("leaves a plain phone number unchanged", () => {
    expect(csvSafeCell("+971501112233")).toBe("+971501112233");
    expect(csvSafeCell("971501112233")).toBe("971501112233");
    expect(csvSafeCell("+971 50 111 2233")).toBe("+971 50 111 2233");
    expect(csvSafeCell("+1 (415) 555-1212")).toBe("+1 (415) 555-1212");
    expect(csvSafeCell("+123456789012345678901")).toBe("'+123456789012345678901");
    expect(csvSafeCell("+cmd")).toBe("'+cmd");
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

  it("puts date, status, and agent filters in the query and caps the read", () => {
    const from = new Date("2026-10-08T00:00:00.000Z");
    const to = new Date("2026-10-08T23:59:59.999Z");
    const where = leadExportWhere({ ...open, from, to, status: "lost", agentId: "omar" }, "ws-north");
    expect(where.workspaceId).toBe("ws-north");
    expect(where.status).toBe("lost");
    expect(where.assignedAgentId).toBe("omar");
    expect(where.systemThread).toBe(false);
    expect(where.AND?.[0]?.OR[0]).toEqual({ firstInboundAt: { gte: from, lte: to } });
    expect(where.AND?.[0]?.OR[1]).toEqual({
      AND: [{ firstInboundAt: null }, { createdAt: { gte: from, lte: to } }],
    });
    expect(leadExportWhere({ ...open, unassignedOnly: true }, "ws-north").assignedAgentId).toBeNull();
    expect(LEAD_EXPORT_CAP).toBe(50_000);
  });
});
