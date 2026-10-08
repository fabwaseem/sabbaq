import { describe, expect, it } from "vitest";
import { handleTurn } from "../src/engine";
import { identityLine } from "../src/copy";
import { isOptOut } from "../src/opt-out";
import { emptyState } from "../src/types";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/seed";

function turn(text: string, state = emptyState(), extra: Record<string, unknown> = {}) {
  return handleTurn({
    state,
    input: { text },
    listings: SEED_LISTINGS,
    agents: SEED_AGENTS,
    rrCursor: 0,
    brokerageName: "Palm Crest Properties",
    leadPhone: "+971500000001",
    ...extra,
  });
}

describe("greeting override and opt-out", () => {
  it("keeps the default greeting and replaces {brand} when an override is set", () => {
    expect(identityLine("en", "Palm Crest Properties")).toBe(
      "Hello, I'm the assistant for Palm Crest Properties. I help with this brokerage's listings and with booking viewings. A RERA-registered agent confirms the price and the appointment.",
    );
    expect(identityLine("en", "Palm Crest Properties", { greetingEn: "Hello from {brand}." })).toBe("Hello from Palm Crest Properties.");
  });

  it("confirms STOP once and then stays silent", () => {
    expect(isOptOut("STOP")).toBe(true);
    expect(isOptOut("unsubscribe")).toBe(true);
    expect(isOptOut("إيقاف")).toBe(true);
    const first = turn("STOP", emptyState(), { optOutEn: "{brand} will stop." });
    expect(first.result.state.optedOut).toBe(true);
    expect(first.result.lead).toEqual([{ text: "Palm Crest Properties will stop.", verbatim: true }]);
    const second = turn("Hello again", first.result.state);
    expect(second.result.lead).toEqual([]);
    expect(second.result.state.optedOut).toBe(true);
    const arabic = turn("إيقاف", emptyState("ar"));
    expect(arabic.result.lead[0]?.text).toContain("لن نرسل");
  });

  it("opts back in only when the lead replies START", () => {
    const stopped = turn("STOP").result.state;
    const quiet = turn("I want a 2 bed in JVC", stopped);
    expect(quiet.result.state.optedOut).toBe(true);
    expect(quiet.result.lead).toEqual([]);
    const started = turn("START", stopped);
    expect(started.result.state.optedOut).toBe(false);
    expect(started.result.lead).toEqual([{ text: "You are opted back in. We can message you again.", verbatim: true }]);
    const arabic = turn("ابدأ", turn("إيقاف", emptyState("ar")).result.state);
    expect(arabic.result.state.optedOut).toBe(false);
    expect(arabic.result.lead[0]?.text).toContain("استئناف");
  });
});
