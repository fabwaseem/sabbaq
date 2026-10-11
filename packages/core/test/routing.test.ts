import { describe, expect, it } from "vitest";
import { pickAgent } from "../src/leads/routing";
import { SEED_AGENTS } from "../src/shared/seed";

describe("routing", () => {
  it("prefers area and language together", () => {
    const arabicJvc = pickAgent({
      agents: SEED_AGENTS,
      area: "JVC",
      language: "ar",
      cursor: 0,
    });
    expect(arabicJvc.agent?.id).toBe("agent_layla");
    expect(arabicJvc.reason).toContain("area + language");

    const arabicDowntown = pickAgent({
      agents: SEED_AGENTS,
      area: "Downtown",
      language: "ar",
      cursor: 0,
    });
    expect(arabicDowntown.agent?.id).toBe("agent_omar");
  });

  it("falls back to the area specialist when language does not overlap", () => {
    const arabicBay = pickAgent({
      agents: SEED_AGENTS,
      area: "Business Bay",
      language: "ar",
      cursor: 0,
    });
    expect(arabicBay.agent?.id).toBe("agent_sara");
    expect(arabicBay.reason).toContain("area");
  });

  it("round-robins inside the matching pool", () => {
    const first = pickAgent({
      agents: SEED_AGENTS,
      area: "Downtown",
      language: "en",
      cursor: 0,
    });
    const second = pickAgent({
      agents: SEED_AGENTS,
      area: "Downtown",
      language: "en",
      cursor: first.nextCursor,
    });
    expect(first.agent?.id).not.toBe(second.agent?.id);
    expect([first.agent?.id, second.agent?.id].sort()).toEqual(["agent_omar", "agent_sara"]);
  });

  it("uses language then the full roster when the area is unknown", () => {
    const decision = pickAgent({
      agents: SEED_AGENTS,
      area: null,
      language: "ar",
      cursor: 0,
    });
    expect(decision.reason).toContain("language");
    expect(["agent_layla", "agent_omar"]).toContain(decision.agent?.id);
  });
});
