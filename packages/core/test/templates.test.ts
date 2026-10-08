import { describe, expect, it } from "vitest";
import { templateForOutbound, tokenHealth, viewingConfirmedMessage } from "../src";

describe("window templates", () => {
  it("picks the utility template for agents, managers, and a confirmed viewing", () => {
    expect(templateForOutbound("agent", "New lead")).toBe("lead_assigned_v1");
    expect(templateForOutbound("manager", "Waiting")).toBe("sla_alert_v1");
    expect(templateForOutbound("lead", viewingConfirmedMessage("en", "tomorrow at 10:00 GST", "Layla").text)).toBe(
      "viewing_confirmed_v1",
    );
    expect(templateForOutbound("lead", viewingConfirmedMessage("ar", "غداً", "Layla").text)).toBe("viewing_confirmed_v1");
    expect(templateForOutbound("lead", "Are you looking to buy or rent?")).toBeNull();
  });

  it("treats a token with no expiry as healthy and a rejected token as invalid", () => {
    expect(tokenHealth({ connected: false })).toBe("missing");
    expect(tokenHealth({ connected: true, expiresAt: null, isValid: true, checkedAt: new Date() })).toBe("ok");
    expect(tokenHealth({ connected: true, expiresAt: new Date(Date.now() + 3 * 86400000), isValid: true })).toBe("expiring");
    expect(tokenHealth({ connected: true, isValid: false, checkedAt: new Date() })).toBe("invalid");
  });
});
