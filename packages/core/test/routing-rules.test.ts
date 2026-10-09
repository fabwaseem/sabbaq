import { describe, expect, it } from "vitest";
import { DEMO_AREAS, parseSpecialities, planAgentImport, pickAgent, type RouteAgent } from "../src";

function agent(patch: Partial<RouteAgent> & Pick<RouteAgent, "id" | "areas" | "languages">): RouteAgent {
  return {
    name: patch.id,
    phone: "+971500000001",
    active: true,
    sortOrder: 0,
    ...patch,
  };
}

const friday = new Date("2026-10-09T08:00:00Z");
const weekday = { sun: { open: "09:00", close: "18:00" }, fri: null };

describe("routing rules", () => {
  const layla = agent({ id: "layla", areas: ["JVC"], languages: ["en", "ar"], sortOrder: 1 });
  const sara = agent({ id: "sara", areas: ["JVC", "Business Bay"], languages: ["en"], sortOrder: 2 });
  const omar = agent({ id: "omar", areas: ["Downtown"], languages: ["en", "ar"], sortOrder: 3 });

  it("keeps area, language, then round-robin", () => {
    expect(pickAgent({ agents: [layla, sara, omar], area: "JVC", language: "ar", cursor: 0 }).reason).toContain("area + language");
    expect(pickAgent({ agents: [layla, sara, omar], area: "Business Bay", language: "ar", cursor: 0 }).reason).toContain("area (");
    expect(pickAgent({ agents: [sara], area: "Downtown", language: "en", cursor: 0 }).reason).toContain("language");
    expect(pickAgent({ agents: [sara, omar], area: null, language: "fr" as "en", cursor: 1 }).reason).toBe("round-robin");
  });

  it("skips an agent who is off shift or full only when someone else can take the lead", () => {
    const off = agent({ id: "off", areas: ["JVC"], languages: ["en"], sortOrder: 1, workingHours: weekday });
    const free = agent({ id: "free", areas: ["JVC"], languages: ["en"], sortOrder: 2 });
    const skipped = pickAgent({ agents: [off, free], area: "JVC", language: "en", cursor: 0, now: friday, timeZone: "Asia/Dubai" });
    expect(skipped.agent?.id).toBe("free");
    expect(skipped.reason).toContain("area + language");

    const only = pickAgent({ agents: [off], area: "JVC", language: "en", cursor: 0, now: friday, timeZone: "Asia/Dubai" });
    expect(only.agent?.id).toBe("off");

    const full = agent({ id: "full", areas: ["JVC"], languages: ["en"], sortOrder: 1, maxOpenLeads: 1, openLeadCount: 1 });
    expect(pickAgent({ agents: [full, free], area: "JVC", language: "en", cursor: 0 }).agent?.id).toBe("free");
    expect(pickAgent({ agents: [full], area: "JVC", language: "en", cursor: 0 }).agent?.id).toBe("full");
  });

  it("lets the listing agent win, and uses the fallback when nobody is available", () => {
    const pinned = agent({ id: "pinned", areas: [], languages: ["en"], sortOrder: 9, maxOpenLeads: 1, openLeadCount: 5 });
    const other = agent({ id: "other", areas: ["JVC"], languages: ["en"], sortOrder: 1 });
    const listing = pickAgent({
      agents: [other, pinned],
      area: "JVC",
      language: "en",
      cursor: 0,
      listingAgentId: "pinned",
    });
    expect(listing.agent?.id).toBe("pinned");
    expect(listing.reason).toContain("listing agent");
    expect(listing.nextCursor).toBe(0);

    const busy = agent({ id: "busy", areas: ["JVC"], languages: ["en"], maxOpenLeads: 1, openLeadCount: 2 });
    const fallback = agent({ id: "desk", areas: [], languages: ["en"], isFallback: true, sortOrder: 5 });
    const decision = pickAgent({ agents: [busy, fallback], area: "JVC", language: "en", cursor: 4 });
    expect(decision.agent?.id).toBe("desk");
    expect(decision.reason).toContain("fallback agent");
    expect(pickAgent({ agents: [], area: "JVC", language: "en", cursor: 0 }).reason).toBe("no active agents");
  });
});

describe("agent csv import", () => {
  it("checks the phone, languages, and areas before creating anyone", () => {
    const csv = [
      "name,phone,languages,areas,gender",
      "Noor,+971501112233,en|ar,marina,female",
      "Bad,123,de,Nowhere,other",
    ].join("\n");
    const plan = planAgentImport(csv, DEMO_AREAS, ["+971501112233"]);
    expect(plan.valid).toBe(false);
    expect(plan.errors.map((error) => error.field)).toEqual(["phone", "languages", "areas", "gender"]);
    expect(plan.toUpdate).toEqual(["+971501112233"]);
  });

  it("accepts whatsapp, communities, semicolon lists, and an optional brn", () => {
    const csv = [
      "name,whatsapp,languages,communities,gender,active,brn",
      "Lina,+971501110000,en;ar,JVC;marina,female,true,12345",
      "Omar,+971501110001,ar,Downtown,male,false,",
    ].join("\n");
    const plan = planAgentImport(csv, DEMO_AREAS, []);
    expect(plan.valid).toBe(true);
    expect(plan.rows[0]).toMatchObject({
      name: "Lina",
      phone: "+971501110000",
      languages: ["en", "ar"],
      areas: ["JVC", "Dubai Marina"],
      gender: "female",
      active: true,
      brn: "12345",
    });
    expect(plan.rows[1]).toMatchObject({ phone: "+971501110001", active: false, brn: null, areas: ["Downtown"] });
    expect(plan.rows[0]?.specialities).toEqual([]);
  });

  it("reads an optional specialities column as free tags", () => {
    const csv = [
      "name,phone,languages,areas,specialities",
      "Lina,+971501110000,en,marina,Off Plan|luxury|LUXURY",
      "Omar,+971501110001,ar,Downtown,",
    ].join("\n");
    const plan = planAgentImport(csv, DEMO_AREAS, []);
    expect(plan.valid).toBe(true);
    expect(plan.rows[0]?.specialities).toEqual(["off-plan", "luxury"]);
    expect(plan.rows[1]?.specialities).toEqual([]);
    const bad = planAgentImport(["name,phone,languages,areas,specialities", "Lina,+971501110000,en,marina,x"].join("\n"), DEMO_AREAS, []);
    expect(bad.errors.map((error) => error.field)).toEqual(["specialities"]);
  });

  it("caps and checks specialities from the API too", () => {
    expect(parseSpecialities(["rent", " Ready "])).toEqual(["rent", "ready"]);
    expect(parseSpecialities(["إيجار"])).toEqual(["إيجار"]);
    expect(parseSpecialities([1])).toBeNull();
    expect(parseSpecialities(Array.from({ length: 11 }, (_, i) => `tag${i}`))).toBeNull();
    expect(parseSpecialities({})).toBeNull();
  });
});
