import { describe, expect, it } from "vitest";
import { classifyGuardrail } from "../src/guardrails";
import { handleTurn } from "../src/engine";
import { identityLine } from "../src/copy";
import { emptyState } from "../src/types";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/seed";

describe("bare agent hand-off", () => {
  it.each(["AGENT", "agent", "Agent.", "وكيل", "موظف", "أبغى وكيل"])("hands off %s the same way as talk to an agent", (text) => {
    expect(classifyGuardrail(text)).toBe("human");
    expect(classifyGuardrail("talk to an agent")).toBe("human");
    const turned = handleTurn({
      state: emptyState(text === "AGENT" || text === "agent" || text === "Agent." ? "en" : "ar"),
      input: { text },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Meridian Properties",
      leadPhone: "+971551000001",
    });
    expect(turned.result.state.handoffSent).toBe(true);
    expect(turned.result.state.handoffReason).toBe("human");
    expect(turned.result.state.status).toBe("handed_off");
    expect(turned.result.agent.length).toBeGreaterThan(0);
  });

  it("does not treat a listing sentence that mentions an agent as a hand-off", () => {
    expect(classifyGuardrail("Is the JVC 2 bed still with an agent?")).toBe("ok");
  });

  it("promises Reply AGENT in the default greeting", () => {
    expect(identityLine("en", "Palm Crest Properties")).toContain("Reply AGENT");
    expect(identityLine("ar", "Palm Crest Properties")).toContain("Reply AGENT");
    expect(identityLine("en", "Palm Crest Properties")).toContain("assistant for Palm Crest Properties");
  });
});
