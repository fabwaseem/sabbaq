import { describe, expect, it } from "vitest";
import { crmEvents, crmPayload, type CrmLeadSnap } from "../src";

function snap(patch: Partial<CrmLeadSnap> = {}): CrmLeadSnap {
  return {
    status: "new",
    handedOff: false,
    viewingBooked: false,
    name: "Noura",
    agent: null,
    language: "en",
    ...patch,
  };
}

describe("crm events", () => {
  it("emits created on insert and keeps updated for a later change", () => {
    const created = crmEvents({
      created: true,
      before: snap(),
      after: snap({ status: "qualifying", language: "ar" }),
    });
    expect(created).toEqual(["lead.created"]);
    const updated = crmEvents({
      created: false,
      before: snap({ status: "qualifying" }),
      after: snap({ status: "qualifying", name: "Noura Ali" }),
    });
    expect(updated).toEqual(["lead.updated"]);
  });

  it("emits handoff and a booked viewing as their own events", () => {
    expect(
      crmEvents({
        created: false,
        before: snap({ status: "qualifying" }),
        after: snap({ status: "handed_off", handedOff: true, agent: "Layla" }),
      }),
    ).toEqual(["lead.handoff", "lead.updated"]);
    expect(
      crmEvents({
        created: false,
        before: snap({ status: "handed_off", handedOff: true }),
        after: snap({ status: "viewing_booked", handedOff: true, viewingBooked: true }),
      }),
    ).toEqual(["viewing.booked"]);
    expect(
      crmEvents({
        created: true,
        before: snap(),
        after: snap({ status: "handed_off", handedOff: true }),
      }),
    ).toEqual(["lead.created", "lead.handoff"]);
  });

  it("signs a stable body that includes the timestamp", () => {
    const body = crmPayload({
      id: "del-1",
      event: "webhook.test",
      createdAt: "2026-10-10T12:00:00.000Z",
      workspaceId: "ws-1",
      data: { ok: true },
    });
    expect(body).toBe(
      '{"id":"del-1","event":"webhook.test","createdAt":"2026-10-10T12:00:00.000Z","workspaceId":"ws-1","data":{"ok":true}}',
    );
  });
});
