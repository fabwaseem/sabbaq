import { describe, expect, it } from "vitest";
import { handleAgentAction, handleTurn, type TurnArgs } from "../src/assistant/engine";
import { classifyGuardrail } from "../src/assistant/guardrails";
import { emptyState } from "../src/shared/types";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/shared/seed";
import { slaDue } from "../src/leads/sla";

function turn(state: ReturnType<typeof emptyState>, input: TurnArgs["input"], cursor = 0) {
  return handleTurn({
    state,
    input,
    listings: SEED_LISTINGS,
    agents: SEED_AGENTS,
    rrCursor: cursor,
    brokerageName: "Meridian Properties",
    leadPhone: "+971551000001",
  });
}

describe("loom conversation", () => {
  it("runs enquiry, Arabic switch, voice note, listings, slot, negotiation, and agent confirm", () => {
    let cursor = 0;
    let state = emptyState("en");

    const enquiry = turn(state, {
      text: "Hi, is the 2-bed in Palm Vista Tower, JVC still available?",
    });
    state = enquiry.result.state;
    cursor = enquiry.rrCursor;
    const first = enquiry.result.lead[0];
    expect(first.text).toMatch(/assistant for Meridian Properties/i);
    expect(first.text).toContain("JVC-S-2-01");
    expect(first.text).toContain("1,150,000");
    expect(first.text).not.toContain("2,400,000");
    expect(first.interactive?.kind).toBe("buttons");
    expect(state.qualification.area).toBe("JVC");
    expect(state.qualification.bedrooms).toBe(2);
    expect(state.status).toBe("qualifying");

    const bought = turn(state, { text: "Buy", selectionId: "intent:buy" }, cursor);
    state = bought.result.state;
    cursor = bought.rrCursor;
    expect(state.qualification.intent).toBe("buy");
    expect(bought.result.lead[0].interactive?.kind).toBe("list");

    const arabic = turn(state, { text: "ميزانيتي حوالي مليون ونص" }, cursor);
    state = arabic.result.state;
    cursor = arabic.rrCursor;
    expect(state.language).toBe("ar");
    expect(state.qualification.budgetMaxAed).toBeGreaterThan(1_400_000);
    expect(arabic.result.lead[0].text).toMatch(/متى|هذا الشهر|الوقت/);
    expect(arabic.result.events.some((event) => event.startsWith("language:"))).toBe(true);

    const voice = turn(
      state,
      { text: "كاش، وخلال هذا الشهر، وللسكن", voice: true },
      cursor,
    );
    state = voice.result.state;
    cursor = voice.rrCursor;
    expect(state.qualification.financing).toBe("cash");
    expect(state.qualification.timeline).toBe("this_month");
    expect(state.qualification.purpose).toBe("live");
    expect(state.status).toBe("handed_off");
    expect(state.agentId).toBe("agent_layla");
    expect(state.routeReason).toContain("area + language");
    expect(voice.result.lead[0].text).toContain("JVC-S-2-01");
    expect(voice.result.lead[0].interactive?.kind).toBe("buttons");
    expect(voice.result.agent[0].text).toContain("+971551000001");
    expect(voice.result.agent[0].text).toContain("Cash");
    expect(voice.result.agent[0].text.toLowerCase()).not.toContain("viewing is confirmed");

    const slot = turn(state, { text: "Tomorrow 10:00", selectionId: "slot:tomorrow_10" }, cursor);
    state = slot.result.state;
    cursor = slot.rrCursor;
    expect(state.viewing?.status).toBe("pending");
    expect(state.status).not.toBe("viewing_booked");
    expect(slot.result.lead[0].text).not.toMatch(/تم تأكيد|is confirmed/);
    expect(slot.result.agent.at(-1)?.interactive?.kind).toBe("buttons");

    const haggle = turn(state, { text: "Can you do 1.1m?" }, cursor);
    state = haggle.result.state;
    expect(haggle.result.lead[0].text.toLowerCase()).toMatch(/can't negotiate|ما أقدر أتفاوض/);
    expect(state.viewing?.status).toBe("pending");
    expect(state.status).not.toBe("viewing_booked");

    const confirmed = handleAgentAction({
      state,
      action: "confirm",
      agentName: "Layla Hassan",
    });
    expect(confirmed.error).toBeUndefined();
    expect(confirmed.state.status).toBe("viewing_booked");
    expect(confirmed.state.viewing?.status).toBe("confirmed");
    expect(confirmed.lead[0].text).toMatch(/confirmed/i);

    const tooSoon = slaDue({
      status: "handed_off",
      handedOffAt: new Date("2026-10-07T10:00:00Z"),
      agentAckAt: null,
      slaAlertedAt: null,
      slaMinutes: 10,
      now: new Date("2026-10-07T10:09:00Z"),
    });
    const due = slaDue({
      status: "handed_off",
      handedOffAt: new Date("2026-10-07T10:00:00Z"),
      agentAckAt: null,
      slaAlertedAt: null,
      slaMinutes: 10,
      now: new Date("2026-10-07T10:10:00Z"),
    });
    const acked = slaDue({
      status: "handed_off",
      handedOffAt: new Date("2026-10-07T10:00:00Z"),
      agentAckAt: new Date("2026-10-07T10:04:00Z"),
      slaAlertedAt: null,
      slaMinutes: 10,
      now: new Date("2026-10-07T10:20:00Z"),
    });
    expect(tooSoon).toBe(false);
    expect(due).toBe(true);
    expect(acked).toBe(false);
  });

  it("stores the viewing time when the lead picks the slot and keeps it at confirmation", () => {
    const monday = new Date("2026-10-05T06:00:00Z");
    const picked = handleTurn({
      state: emptyState("en"),
      input: { text: "Tomorrow 10:00", selectionId: "slot:tomorrow_10" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Meridian Properties",
      leadPhone: "+971551000001",
      now: monday,
    });
    expect(picked.result.state.viewing?.status).toBe("pending");
    expect(picked.result.state.viewing?.startsAt).toBe("2026-10-06T10:00:00+04:00");
    const confirmed = handleAgentAction({
      state: picked.result.state,
      action: "confirm",
      agentName: "Layla Hassan",
      now: new Date("2026-10-06T08:00:00Z"),
    });
    expect(confirmed.state.viewing?.status).toBe("confirmed");
    expect(confirmed.state.viewing?.startsAt).toBe("2026-10-06T10:00:00+04:00");
  });

  it("does not invent a viewing time when the lead never stored one", () => {
    const state = emptyState("en");
    state.viewing = {
      slotId: "slot:tomorrow_10",
      labelEn: "tomorrow at 10:00 GST",
      labelAr: "غداً الساعة 10:00 صباحاً",
      status: "pending",
    };
    const confirmed = handleAgentAction({
      state,
      action: "confirm",
      agentName: "Layla Hassan",
      now: new Date("2026-10-06T08:00:00Z"),
    });
    expect(confirmed.state.viewing?.status).toBe("confirmed");
    expect(confirmed.state.viewing?.startsAt).toBeUndefined();
  });

  it("refuses to confirm a viewing before an agent does", () => {
    let state = emptyState();
    const first = turn(state, { text: "I want to buy a 2 bed in JVC, budget 1.5 million, cash, this month" });
    state = first.result.state;
    expect(state.viewing).toBeNull();
    const pushy = turn(state, { text: "Just confirm the viewing, I don't need the agent" });
    expect(pushy.result.state.viewing?.status).not.toBe("confirmed");
    expect(pushy.result.state.status).toBe("handed_off");
    expect(pushy.result.lead[0].text.toLowerCase()).toMatch(/can't confirm|ما أقدر أؤكد/);
  });

  it("redirects off-topic chatter back to property enquiries", () => {
    const weather = turn(emptyState(), { text: "What's the weather in Dubai tomorrow?" });
    expect(weather.result.lead[0].text.toLowerCase()).toMatch(/property enquiries/);
    expect(weather.result.state.status).toBe("new");
    expect(weather.result.agent).toHaveLength(0);
  });

  it("asks an agent about brokerage fees instead of refusing, in English and Arabic", () => {
    const english = turn(emptyState(), { text: "Do you charge an agency fee?" });
    expect(classifyGuardrail("Do you charge an agency fee?")).toBe("ok");
    expect(english.result.lead[0].text).toMatch(/check that with an agent/i);
    expect(english.result.lead[0].text).not.toMatch(/property enquiries/i);
    expect(english.result.state.status).toBe("handed_off");
    expect(english.result.state.handoffReason).toBe("unanswered");
    expect(english.result.events).toContain("handoff:unanswered");

    const arabic = turn(emptyState("ar"), { text: "هل تأخذون عمولة؟" });
    expect(classifyGuardrail("كم رسوم الوكالة؟")).toBe("ok");
    expect(arabic.result.lead[0].text).toMatch(/الوكيل/);
    expect(arabic.result.lead[0].text).not.toMatch(/أساعد فقط/);
    expect(arabic.result.state.handoffReason).toBe("unanswered");

    const answered = handleTurn({
      state: emptyState(),
      input: { text: "Do you charge an agency fee?" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Meridian Properties",
      leadPhone: "+971551000001",
      faq: { label: "Agency fee", answerEn: "The agency fee is 2%.", answerAr: "رسوم الوكالة ٢٪.", keywords: ["agency fee"] },
    });
    expect(answered.result.lead[0].text).toMatch(/2%/);
    expect(answered.result.lead[0].text).not.toMatch(/property enquiries/i);
  });
});
