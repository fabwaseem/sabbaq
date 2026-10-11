import { describe, expect, it } from "vitest";
import { buildPayload, demoRequestAccepted, teamSizeFromAgents } from "../src/lib/form";

describe("demo request", () => {
  it("accepts only HTTP 201", () => {
    expect(demoRequestAccepted(201)).toBe(true);
    expect(demoRequestAccepted(200)).toBe(false);
    expect(demoRequestAccepted(204)).toBe(false);
    expect(demoRequestAccepted(500)).toBe(false);
  });

  it("sends the same payload shape, including startedAt and the honeypot", () => {
    const body = buildPayload({
      name: "Lina",
      brokerage: "Hills Realty",
      phoneE164: "+971501234567",
      teamSize: teamSizeFromAgents("24"),
      leadVolume: "300-800",
      locale: "en",
      honeypot: "",
      startedAt: 1_700_000_000_000,
      pagePath: "/en/book",
      now: 1_700_000_000_000 + 4500,
      utm: { source: "pf" },
    });
    expect(body).toMatchObject({
      name: "Lina",
      brokerage: "Hills Realty",
      whatsapp: "+971501234567",
      phone: "+971501234567",
      agents: "11-30",
      teamSize: "11-30",
      locale: "en",
      honeypot: "",
      website: "",
      startedAt: 1_700_000_000_000,
      elapsedMs: 4500,
      pagePath: "/en/book",
      leadVolume: "300-800",
      utm: { source: "pf" },
    });
  });
});
