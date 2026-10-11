import { describe, expect, it } from "vitest";
import { handleTurn } from "../src/assistant/engine";
import { identityLine } from "../src/messaging/copy";
import {
  attachDisclosure,
  DEFAULT_DISCLOSURE_AR,
  DEFAULT_DISCLOSURE_EN,
  DISCLOSURE_SILENCE_MS,
  disclosureIdentifiesAssistant,
} from "../src/assistant/disclosure";
import { isMarketingConsent, isOptOut } from "../src/leads/opt-out";
import { emptyState } from "../src/shared/types";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/shared/seed";

function turn(text: string, state = emptyState(), extra: Record<string, unknown> = {}) {
  const { selectionId, buttonPayload, ...rest } = extra;
  return handleTurn({
    state,
    input: {
      text,
      ...(typeof selectionId === "string" ? { selectionId } : {}),
      ...(typeof buttonPayload === "string" ? { buttonPayload } : {}),
    },
    listings: SEED_LISTINGS,
    agents: SEED_AGENTS,
    rrCursor: 0,
    brokerageName: "Palm Crest Properties",
    leadPhone: "+971500000001",
    ...rest,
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
    expect(isOptOut("  unsubscribe  ")).toBe(true);
    expect(isOptOut("إيقاف")).toBe(true);
    expect(isOptOut("توقف")).toBe(true);
    expect(isOptOut("الغاء الاشتراك")).toBe(true);
    expect(isOptOut("إلغاء الاشتراك")).toBe(true);
    expect(isOptOut("STOP please")).toBe(false);
    expect(isOptOut("please don't stop sending listings")).toBe(false);
    expect(isOptOut("stop by the office")).toBe(false);
    expect(isOptOut("أبحث عن شقة ولا توقف البحث")).toBe(false);
    expect(turn("please don't stop sending listings").result.state.optedOut).toBe(false);
    expect(turn("stop by the office").result.state.optedOut).toBe(false);
    expect(turn("STOP please").result.state.optedOut).toBe(false);
    expect(turn("أبحث عن شقة ولا توقف البحث", emptyState("ar")).result.state.optedOut).toBe(false);
    const first = turn("STOP", emptyState(), { optOutEn: "{brand} will stop." });
    expect(first.result.state.optedOut).toBe(true);
    expect(first.result.lead).toEqual([{ text: "Palm Crest Properties will stop.", verbatim: true }]);
    const second = turn("Hello again", first.result.state);
    expect(second.result.lead).toEqual([]);
    expect(second.result.state.optedOut).toBe(true);
    const arabic = turn("إيقاف", emptyState("ar"));
    expect(arabic.result.lead[0]?.text).toContain("لن نرسل");
    const firstWord = turn("توقف");
    expect(firstWord.result.state.language).toBe("ar");
    expect(firstWord.result.lead[0]?.text).toContain("لن نرسل");
    expect(turn("Yes", emptyState("ar")).result.state.language).toBe("ar");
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

  it("opts out from Meta's button payload and from the Arabic keywords", () => {
    const button = turn("Stop promotions", emptyState(), { buttonPayload: "Stop promotions" });
    expect(button.result.state.optedOut).toBe(true);
    expect(button.result.events).toContain("opt_out_button");
    expect(button.result.lead).toHaveLength(1);
    const again = turn("Hello", button.result.state, { buttonPayload: "Stop promotions" });
    expect(again.result.lead).toEqual([]);

    const stopped = turn("توقف", emptyState("ar"));
    expect(stopped.result.state.optedOut).toBe(true);
    expect(stopped.result.lead[0]?.text).toContain("لن نرسل");
    const unsubscribed = turn("الغاء الاشتراك", emptyState("ar"));
    expect(unsubscribed.result.state.optedOut).toBe(true);
    expect(unsubscribed.result.events).toContain("opt_out_keyword");
  });

  it("does not treat a qualification button as opt-out", () => {
    const bought = turn("Buy", emptyState(), { selectionId: "intent:buy" });
    expect(bought.result.state.optedOut).toBe(false);
    expect(bought.result.lead.length).toBeGreaterThan(0);
  });

  it("records marketing consent only for the explicit button", () => {
    expect(isMarketingConsent("consent:marketing")).toBe(true);
    expect(isMarketingConsent("intent:buy")).toBe(false);
    const inbound = turn("Hi");
    expect(inbound.result.events).not.toContain("marketing_consent");
    const explicit = turn("Yes", emptyState(), { selectionId: "consent:marketing" });
    expect(explicit.result.events).toContain("marketing_consent");
    expect(explicit.result.state.optedOut).toBe(false);
  });

  it("marks a disclosure due without baking it into the reply the model can rewrite", () => {
    const now = new Date("2026-10-09T12:00:00Z");
    const line = DEFAULT_DISCLOSURE_EN.replace("{brand}", "Palm Crest Properties");
    const first = turn("Hi", emptyState(), { disclosureRequired: true, now });
    expect(first.result.disclosure).toBe(line);
    expect(first.result.lead[0]?.text.includes(line)).toBe(false);
    expect(first.result.events).toContain("disclosure");
    expect(first.result.state.disclosedAt).toBeFalsy();
    expect(attachDisclosure("Rewritten pitch.", line).startsWith(line)).toBe(true);

    const sent = { ...first.result.state, disclosedAt: now.toISOString() };
    const soon = turn("A 2 bed", sent, { disclosureRequired: true, now, lastActivityAt: now });
    expect(soon.result.disclosure).toBeUndefined();
    expect(soon.result.events).not.toContain("disclosure");

    const later = new Date(now.getTime() + DISCLOSURE_SILENCE_MS);
    const again = turn("Still looking", sent, {
      disclosureRequired: true,
      now: later,
      lastActivityAt: now,
    });
    expect(again.result.disclosure).toBe(line);
    expect(again.result.lead[0]?.text.includes(line)).toBe(false);
    expect(again.result.state.disclosedAt).toBe(now.toISOString());

    const arabic = turn("مرحبا", emptyState("ar"), { disclosureRequired: true, now });
    expect(arabic.result.disclosure).toContain(DEFAULT_DISCLOSURE_AR.split("{brand}")[0] ?? "");
    expect(arabic.result.lead[0]?.text.includes("المساعد الذكي")).toBe(false);

    const demo = turn("Hi");
    expect(demo.result.disclosure).toBeUndefined();
    expect(demo.result.lead[0]?.text ?? "").not.toContain("AI assistant");
    expect(demo.result.events).not.toContain("disclosure");

    const saved = turn("Hi", emptyState(), { disclosureEn: "Assistant for {brand}." });
    expect(saved.result.disclosure).toBe("Assistant for Palm Crest Properties.");
    expect(saved.result.lead[0]?.text.startsWith("Assistant for Palm Crest Properties.")).toBe(false);

    const stopped = turn("STOP", emptyState(), { disclosureRequired: true, now });
    expect(stopped.result.lead[0]?.text).toBe("You are opted out. We will not send further automated messages.");
    expect(stopped.result.disclosure).toBeUndefined();
    expect(stopped.result.events).not.toContain("disclosure");

    expect(disclosureIdentifiesAssistant("en", "You're chatting with an AI assistant.")).toBe(true);
    expect(disclosureIdentifiesAssistant("en", "Hello from the office.")).toBe(false);
    expect(disclosureIdentifiesAssistant("ar", "هذا مساعد ذكي.")).toBe(true);
    expect(disclosureIdentifiesAssistant("ar", "هذا المساعد الذكي.")).toBe(true);
    expect(disclosureIdentifiesAssistant("ar", "هذا الذكاء الاصطناعي.")).toBe(true);
    expect(disclosureIdentifiesAssistant("ar", "مرحبا بك.")).toBe(false);
  });
});
