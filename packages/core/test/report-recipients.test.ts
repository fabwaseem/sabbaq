import { describe, expect, it } from "vitest";
import { normalizeReportRecipients } from "../src";

describe("report recipients", () => {
  it("keeps a name, contact, weekday, and time, and drops a broken row", () => {
    expect(
      normalizeReportRecipients([
        { name: "Hana", contact: "hana@example.com", weekday: 1, time: "09:00" },
        { name: "No time", contact: "+971500000099", weekday: 2, time: "9am" },
      ]),
    ).toEqual([{ name: "Hana", contact: "hana@example.com", weekday: 1, time: "09:00" }]);
  });
});
