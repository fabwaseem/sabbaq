import { describe, expect, it } from "vitest";
import { handleTurn } from "../src/assistant/engine";
import { takeoverMessage } from "../src/messaging/copy";
import { emptyState } from "../src/shared/types";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/shared/seed";

describe("human handoff", () => {
  it("pauses the assistant after AGENT or وكيل and says who replies and when", () => {
    for (const text of ["AGENT", "وكيل"]) {
      const arabic = text === "وكيل";
      const turned = handleTurn({
        state: emptyState(arabic ? "ar" : "en"),
        input: { text },
        listings: SEED_LISTINGS,
        agents: SEED_AGENTS,
        rrCursor: 0,
        brokerageName: "Meridian Properties",
        leadPhone: "+971551000001",
        pauseOnHandoff: true,
        slaMinutes: 10,
      });
      expect(turned.result.state.humanHeld).toBe(true);
      expect(turned.result.lead[0]?.text).toContain(arabic ? "10" : "10");
      expect(turned.result.lead[0]?.text).toMatch(arabic ? /يرد خلال/ : /reply within/);
      const again = handleTurn({
        state: turned.result.state,
        input: { text: arabic ? "كم السعر" : "What is the price?" },
        listings: SEED_LISTINGS,
        agents: SEED_AGENTS,
        rrCursor: turned.rrCursor,
        brokerageName: "Meridian Properties",
        leadPhone: "+971551000001",
        pauseOnHandoff: true,
      });
      expect(again.result.lead).toEqual([]);
      expect(again.result.state.humanHeld).toBe(true);
    }
  });

  it("keeps the demo handoff sentence and still replies until an agent takes the thread", () => {
    const turned = handleTurn({
      state: emptyState(),
      input: { text: "AGENT" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Meridian Properties",
      leadPhone: "+971551000001",
    });
    expect(turned.result.state.humanHeld).toBe(false);
    expect(turned.result.lead[0]?.text).toContain("I've handed you to");
    expect(turned.result.lead[0]?.text).not.toContain("reply within");
    const again = handleTurn({
      state: turned.result.state,
      input: { text: "Any update?" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: turned.rrCursor,
      brokerageName: "Meridian Properties",
      leadPhone: "+971551000001",
    });
    expect(again.result.lead.length).toBeGreaterThan(0);
  });

  it("writes the takeover line in English and Arabic", () => {
    expect(takeoverMessage("en", "Layla Hassan", 10)).toBe(
      "Layla Hassan has this chat now and will reply within 10 minutes.",
    );
    expect(takeoverMessage("ar", "Layla Hassan", 10)).toContain("يرد خلال 10 دقيقة");
    expect(takeoverMessage("ar", "Layla Hassan", 10)).toContain("Layla Hassan");
  });
});
