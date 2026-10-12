import { describe, expect, it } from "vitest";
import { classifyGuardrail } from "../src/assistant/guardrails";
import { handleTurn } from "../src/assistant/engine";
import { embedLatin } from "../src/messaging/bidi";
import { identityLine } from "../src/messaging/copy";
import { emptyState } from "../src/shared/types";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/shared/seed";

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

  it("keeps the demo greeting identical to the original line", () => {
    expect(identityLine("en", "Palm Crest Properties")).toBe(
      "Hello, I'm the assistant for Palm Crest Properties. I help with this brokerage's listings and with booking viewings. A RERA-registered agent confirms the price and the appointment.",
    );
    expect(identityLine("ar", "Palm Crest Properties")).toBe(
      `أهلاً، أنا المساعد في ${embedLatin("Palm Crest Properties")}. أساعد في الاستفسارات عن عقارات المكتب وحجز المعاينات. السعر والموعد يؤكدهما وكيل مرخّص من ريرا.`,
    );
  });

  it("adds the agent hint only when the workspace asks for it", () => {
    const hinted = identityLine("en", "Palm Crest Properties", { agentHint: true });
    expect(hinted).toBe(
      "Hello, I'm the assistant for Palm Crest Properties. I help with this brokerage's listings and with booking viewings. A RERA-registered agent confirms the price and the appointment. Reply AGENT to reach a person.",
    );
    expect(identityLine("ar", "Palm Crest Properties", { agentHint: true })).toContain(embedLatin("AGENT"));
    expect(identityLine("ar", "Palm Crest Properties", { agentHint: true })).not.toContain(" Reply AGENT ");
  });
});
