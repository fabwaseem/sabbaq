import { describe, expect, it } from "vitest";
import {
  closedWindowTemplates,
  DEFAULT_TEMPLATES,
  fillTemplate,
  realDetail,
  templateFormatIssues,
  roleForClosedWindow,
  templateBody,
  templateForOutbound,
  templateParams,
  tokenHealth,
  viewingConfirmedMessage,
} from "../src";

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

  it("fills follow-ups, nudges, and reminders with real details", () => {
    expect(roleForClosedWindow("agent", "New lead")).toBe("assignment");
    expect(roleForClosedWindow("manager", "Waiting")).toBe("sla");
    expect(roleForClosedWindow("lead", "A follow-up on the villa")).toBe("follow_up");
    expect(roleForClosedWindow("lead", "متابعة على الفيلا")).toBe("follow_up");
    expect(roleForClosedWindow("lead", "viewing reminder for tomorrow")).toBe("viewing_reminder");
    expect(roleForClosedWindow("lead", "تذكير بالمعاينة غداً")).toBe("viewing_reminder");
    expect(roleForClosedWindow("lead", "Are you looking to buy or rent?")).toBeNull();
    expect(closedWindowTemplates("assignment")[0]).toBe("lead_assigned_v2");
    expect(closedWindowTemplates("viewing_reminder")).toEqual(["viewing_reminder_v1"]);

    const details = {
      leadName: "Amina Al Farsi",
      area: "JVC",
      budget: "AED 1500000",
      listing: "2 bed in Palm Vista Tower",
      agentName: "Layla Hassan",
      leadLink: "https://app.getsabbaq.com/leads/lead-1",
      when: "Saturday at 11:00 GST",
      language: "en" as const,
    };
    for (const name of ["lead_assigned_v2", "sla_alert_v2", "lead_followup_v2", "viewing_reminder_v1", "viewing_confirmed_v2"]) {
      const params = templateParams(name, details);
      const body = templateBody(name, "en");
      expect(body).toBeTruthy();
      const filled = fillTemplate(body ?? "", params);
      expect(filled).not.toMatch(/\{\{/);
      expect(params.join(" ")).not.toMatch(/\{\{|\[name\]|\[link\]|\[Listing/i);
      expect(filled).toContain("Amina Al Farsi");
    }
    const follow = templateParams("lead_followup_v2", { ...details, leadName: "[name]", area: "", budget: "{{1}}" });
    expect(follow[0]).toBe("Not shared yet");
    expect(follow[1]).toBe("Layla Hassan");
    expect(follow[2]).toBe("2 bed in Palm Vista Tower");
    expect(follow[3]).toBe("Not shared yet");
    expect(follow[4]).toBe("Not shared yet");
    expect(realDetail("  ", "ar")).toBe("لم يُذكر");
    const reminder = templateParams("viewing_reminder_v1", details);
    expect(reminder[3]).toBe("Saturday at 11:00 GST");
    const arabic = fillTemplate(
      templateBody("viewing_reminder_v1", "ar") ?? "",
      templateParams("viewing_reminder_v1", { ...details, language: "ar", when: "السبت الساعة 11:00 صباحاً" }),
    );
    expect(arabic).toContain("تذكير بالمعاينة");
    expect(arabic).toContain("Layla Hassan");
    expect(arabic).toContain("Palm Vista Tower");
    expect(arabic).toContain("السبت الساعة 11:00 صباحاً");
    expect(arabic).not.toMatch(/اليوم[.!]?$/);
  });

  it("keeps every default template inside Meta's body rules", () => {
    expect(DEFAULT_TEMPLATES.length).toBeGreaterThan(0);
    for (const template of DEFAULT_TEMPLATES) {
      expect(templateFormatIssues(template), `${template.name}/${template.language}`).toEqual([]);
    }
  });

  it("treats a token with no expiry as healthy and a rejected token as invalid", () => {
    expect(tokenHealth({ connected: false })).toBe("missing");
    expect(tokenHealth({ connected: true, expiresAt: null, isValid: true, checkedAt: new Date() })).toBe("ok");
    expect(tokenHealth({ connected: true, expiresAt: new Date(Date.now() + 3 * 86400000), isValid: true })).toBe("expiring");
    expect(tokenHealth({ connected: true, isValid: false, checkedAt: new Date() })).toBe("invalid");
  });
});
