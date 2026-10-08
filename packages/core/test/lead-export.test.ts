import { describe, expect, it } from "vitest";
import { leadExportEvent } from "../src";

describe("lead export events", () => {
  it("fires when a lead is handed off and again when the viewing is confirmed", () => {
    expect(leadExportEvent({ status: "qualifying", viewingConfirmed: false }, { status: "handed_off", viewingConfirmed: false })).toBe(
      "qualified",
    );
    expect(leadExportEvent({ status: "handed_off", viewingConfirmed: false }, { status: "handed_off", viewingConfirmed: false })).toBeNull();
    expect(
      leadExportEvent({ status: "handed_off", viewingConfirmed: false }, { status: "viewing_booked", viewingConfirmed: true }),
    ).toBe("viewing_confirmed");
  });
});
