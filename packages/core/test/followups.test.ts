import { describe, expect, it } from "vitest";
import { guardrailReply, matchesMessage, questionMessage } from "../src/messaging/copy";
import { handleTurn } from "../src/assistant/engine";
import { formatListingLine, rankListings } from "../src/listings/listings";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/shared/seed";
import { emptyQualification, emptyState, type Listing } from "../src/shared/types";

function qualifyBuy(budgetMax = 1_200_000) {
  const state = emptyState("ar");
  state.greeted = true;
  state.status = "qualifying";
  state.qualification.intent = "buy";
  state.qualification.budgetMinAed = Math.round(budgetMax * 0.8);
  state.qualification.budgetMaxAed = budgetMax;
  state.qualification.area = "JVC";
  state.qualification.bedrooms = 2;
  state.qualification.timeline = "this_month";
  state.qualification.financing = "cash";
  return state;
}

describe("listing budget", () => {
  it("does not offer another area above the stated budget", () => {
    const q = emptyQualification();
    q.intent = "buy";
    q.area = "JVC";
    q.bedrooms = 1;
    q.budgetMinAed = 960_000;
    q.budgetMaxAed = 1_200_000;
    const ranked = rankListings(q, SEED_LISTINGS, 3);
    expect(ranked.map((row) => row.listing.ref)).not.toContain("BBY-S-1-11");
    expect(ranked[0]?.listing.ref).toBe("JVC-S-1-02");
    expect(ranked[0]?.alternative).toBe(false);
    expect(ranked.every((row) => row.listing.community !== "JVC" ? row.listing.priceAed <= 1_200_000 : true)).toBe(true);
    expect(ranked.every((row) => row.listing.priceAed <= Math.round(1_200_000 * 1.1))).toBe(true);
  });

  it("labels a same-area listing within 10 percent and skips a dearer other area", () => {
    const q = emptyQualification();
    q.intent = "buy";
    q.area = "JVC";
    q.bedrooms = 2;
    q.budgetMaxAed = 1_200_000;
    const over: Listing = { ...SEED_LISTINGS[0], ref: "JVC-OVER", priceAed: 1_300_000 };
    const bay: Listing = { ...SEED_LISTINGS[10], ref: "BBY-OVER", priceAed: 1_450_000, bedrooms: 2 };
    const ranked = rankListings(q, [over, bay], 3);
    expect(ranked.map((row) => row.listing.ref)).toEqual(["JVC-OVER"]);
    expect(ranked[0]?.overBudget).toBe(true);
    const english = formatListingLine(over, "en", true, true);
    expect(english.startsWith("Slightly over budget")).toBe(true);
    expect(english).not.toMatch(/^Alternative/);
    const arabic = formatListingLine(over, "ar", true, true);
    expect(arabic).toContain("أعلى من الميزانية قليلاً");
    const shown = matchesMessage("en", ranked, "Layla Hassan", "Palm Crest Properties", false).text;
    expect(shown).toContain("Slightly over budget");
    expect(shown).not.toContain("BBY-OVER");
  });
});

describe("agent gender", () => {
  it("uses feminine Arabic for Layla and Sara, masculine for Omar, and no pronoun when unknown", () => {
    expect(SEED_AGENTS.find((agent) => agent.name === "Layla Hassan")?.gender).toBe("female");
    expect(SEED_AGENTS.find((agent) => agent.name === "Sara Quinn")?.gender).toBe("female");
    expect(SEED_AGENTS.find((agent) => agent.name === "Omar Farid")?.gender).toBe("male");

    const female = guardrailReply("negotiate", "ar", "Layla Hassan", "female");
    expect(female).toContain("وهي وكيلة مرخّصة");
    expect(female).not.toContain("وهو وكيل");

    const male = guardrailReply("negotiate", "ar", "Omar Farid", "male");
    expect(male).toContain("وهو وكيل مرخّص");
    const viewing = guardrailReply("viewing_confirm", "ar", "Omar Farid", "male");
    expect(viewing).toContain("وكيل مرخّص");
    expect(viewing).toContain("وهو اللي");

    const unknown = guardrailReply("negotiate", "ar", "Agent", null);
    expect(unknown).not.toMatch(/وهو|وهي/);

    const state = qualifyBuy();
    const handed = handleTurn({
      state,
      input: { text: "للسكن", selectionId: "purpose:live" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971551000001",
    });
    expect(handed.result.state.agentName).toBe("Layla Hassan");
    expect(handed.result.lead[0].text).toContain("تؤكده");
    expect(handed.result.lead[0].text).not.toContain("يؤكده");
  });
});

describe("rent move-in", () => {
  it("asks rent leads for a move-in date and keeps the buy question", () => {
    const rent = emptyQualification();
    rent.intent = "rent";
    const buy = emptyQualification();
    buy.intent = "buy";

    const english = questionMessage("timeline", "en", rent, "Palm Crest Properties", false);
    expect(english.text).toMatch(/move in/i);
    expect(english.text).not.toMatch(/buy/i);
    expect(english.interactive?.kind).toBe("list");
    if (english.interactive?.kind === "list") {
      expect(english.interactive.sections[0].rows.map((row) => row.title)).toEqual([
        "This month",
        "In 1–3 months",
        "In 3–6 months",
        "Flexible",
      ]);
    }

    const arabic = questionMessage("timeline", "ar", rent, "Palm Crest Properties", false);
    expect(arabic.text).toContain("متى تبي تنتقل؟");
    expect(arabic.text).not.toContain("تشتري");

    const buyer = questionMessage("timeline", "en", buy, "Palm Crest Properties", false);
    expect(buyer.text).toMatch(/move or buy/i);
    if (buyer.interactive?.kind === "list") {
      expect(buyer.interactive.sections[0].rows.map((row) => row.title)).toContain("Just looking");
    }
  });
});

describe("lead said", () => {
  it("omits a tap and keeps the most informative free-text line", () => {
    const state = qualifyBuy();
    state.language = "en";
    const said = handleTurn({
      state,
      input: { text: "I want a two bedroom in JVC with a big balcony" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971551000001",
    });
    expect(said.result.state.leadQuote).toContain("two bedroom");
    const tapped = handleTurn({
      state: said.result.state,
      input: { text: "للسكن", selectionId: "purpose:live" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971551000001",
    });
    const card = tapped.result.agent.map((message) => message.text).join("\n");
    expect(card).toContain("Lead said:");
    expect(card).toContain("two bedroom");
    expect(card).not.toContain("للسكن");

    const onlyTap = handleTurn({
      state: qualifyBuy(),
      input: { text: "للسكن", selectionId: "purpose:live" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971551000001",
    });
    expect(onlyTap.result.agent[0].text).not.toContain("Lead said:");
  });
});
