import { describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATES, templateComponents, templateForOutbound, templateVariables, tokenHealth, viewingConfirmedMessage } from "../src";

describe("default templates", () => {
  it("adds the follow-up and viewing reminder in English and Arabic", () => {
    const keys = DEFAULT_TEMPLATES.map((template) => `${template.name}/${template.language}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(
      expect.arrayContaining(["lead_followup_v1/en", "lead_followup_v1/ar", "viewing_reminder_v1/en", "viewing_reminder_v1/ar"]),
    );
    expect(DEFAULT_TEMPLATES).toHaveLength(10);
    for (const template of DEFAULT_TEMPLATES) {
      expect(template.name).toMatch(/^[a-z0-9_]{1,512}$/);
      expect(template.body.length).toBeLessThanOrEqual(1024);
    }
  });

  it("sends example values for a variable body and none for the old static bodies", () => {
    for (const template of DEFAULT_TEMPLATES) {
      const [body] = templateComponents(template);
      if (templateVariables(template.body).length) {
        expect(body.example?.body_text).toEqual([template.examples]);
      } else {
        expect(body).toEqual({ type: "BODY", text: template.body });
        expect(body).not.toHaveProperty("example");
      }
    }
    const followup = DEFAULT_TEMPLATES.find((template) => template.name === "lead_followup_v1" && template.language === "en")!;
    expect(templateComponents(followup)[0].example).toEqual({ body_text: [["Sara", "a 2 bedroom apartment in JVC"]] });
  });

  it("keeps the same variables in both languages and never starts or ends a body with one", () => {
    const names = new Set(DEFAULT_TEMPLATES.map((template) => template.name));
    for (const name of names) {
      const [en, ar] = (["en", "ar"] as const).map((language) => DEFAULT_TEMPLATES.find((row) => row.name === name && row.language === language)!);
      expect(templateVariables(ar.body)).toEqual(templateVariables(en.body));
      for (const template of [en, ar]) {
        expect(template.body.trim()).not.toMatch(/^\{\{|\}\}[.!؟?]?$/);
      }
    }
  });

  it("refuses a variable body with missing examples or numbering gaps", () => {
    expect(() => templateComponents({ name: "x", body: "Hi {{1}} there." })).toThrow(/example/);
    expect(() => templateComponents({ name: "x", body: "Hi {{1}} and {{3}} there.", examples: ["a", "b"] })).toThrow(/numbered/);
    expect(() => templateComponents({ name: "x", body: "Hi {{1}} there.", examples: [" "] })).toThrow(/example/);
    expect(templateVariables("A {{ 1 }} b {{2}}")).toEqual([1, 2]);
  });
});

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
