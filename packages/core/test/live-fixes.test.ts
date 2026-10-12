import { describe, expect, it } from "vitest";
import { FSI, PDI, isolateModelRuns } from "../src/messaging/bidi";
import { agentCard, buildSummary, matchesMessage, noMatchMessage } from "../src/messaging/copy";
import { handleTurn } from "../src/assistant/engine";
import { extractFromText } from "../src/leads/extract";
import { formatBudgetRange } from "../src/billing/money";
import { rankListings } from "../src/listings/listings";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/shared/seed";
import { emptyQualification, emptyState } from "../src/shared/types";

function turn(text: string, extra: Parameters<typeof handleTurn>[0] = {
  state: emptyState(),
  input: { text },
  listings: SEED_LISTINGS,
  agents: SEED_AGENTS,
  rrCursor: 0,
  brokerageName: "Palm Crest Properties",
  leadPhone: "+971551000001",
}) {
  return handleTurn({ ...extra, input: { ...extra.input, text } });
}

describe("colloquial hundreds", () => {
  it("reads Gulf سبعمية as 700 thousand inside a million", () => {
    const spoken = extractFromText("مليون وسبعمية ألف");
    expect(spoken.budgetMaxAed).toBe(1_700_000);
    expect(spoken.budgetMinAed).toBe(1_360_000);

    const around = extractFromText("حوالي مليون وسبعمية ألف");
    expect(around.budgetMinAed).toBe(1_530_000);
    expect(around.budgetMaxAed).toBe(1_870_000);
    expect(formatBudgetRange(around.budgetMinAed, around.budgetMaxAed)).toBe("about AED\u00A01.7m");
    expect(formatBudgetRange(spoken.budgetMinAed, spoken.budgetMaxAed)).toBe("about AED\u00A01.7m");
  });

  it("does not fold a bedroom count into ٢٠٠ ألف", () => {
    const spoken = extractFromText("أبغى أستأجر ثلاث غرف في دبي هيلز وميزانيتي ٢٠٠ ألف");
    expect(spoken.intent).toBe("rent");
    expect(spoken.bedrooms).toBe(3);
    expect(spoken.area).toBe("Dubai Hills");
    expect(spoken.budgetMaxAed).toBe(220_000);
    expect(spoken.budgetMinAed).toBe(180_000);
    expect(formatBudgetRange(spoken.budgetMinAed, spoken.budgetMaxAed)).toBe("about AED\u00A0200k");
  });

  it("shows the stated amount, and a range only for a real band or quote", () => {
    expect(formatBudgetRange(1_360_000, 1_700_000)).toBe("about AED\u00A01.7m");
    expect(formatBudgetRange(160_000, 200_000)).toBe("about AED\u00A0200k");
    expect(formatBudgetRange(Math.round(203_000 * 0.9), Math.round(203_000 * 1.1))).toBe("about AED\u00A0200k");
    expect(formatBudgetRange(60_000, 75_000)).toBe("about AED\u00A075k");
    expect(formatBudgetRange(1_000_000, 2_000_000)).toBe("AED\u00A01m–2m");
    expect(formatBudgetRange(80_000, 120_000)).toBe("AED\u00A080k–120k");
    expect(formatBudgetRange(1_000_000, 1_500_000)).toBe("AED\u00A01m–1.5m");
  });

  it("accepts colloquial and MSA hundreds", () => {
    const cases: Array<[string, number]> = [
      ["مية ألف", 100_000],
      ["ميه ألف", 100_000],
      ["ميتين ألف", 200_000],
      ["تلتمية ألف", 300_000],
      ["ثلاثمية ألف", 300_000],
      ["ربعمية ألف", 400_000],
      ["خمسمية ألف", 500_000],
      ["ستمية ألف", 600_000],
      ["سبعمية ألف", 700_000],
      ["تمنمية ألف", 800_000],
      ["ثمانمية ألف", 800_000],
      ["تسعمية ألف", 900_000],
      ["ثلاثمئة ألف", 300_000],
      ["ثلاثمائة ألف", 300_000],
      ["أربعمئة ألف", 400_000],
      ["أربعمائة ألف", 400_000],
      ["خمسمئة ألف", 500_000],
      ["خمسمائة ألف", 500_000],
      ["ستمئة ألف", 600_000],
      ["ستمائة ألف", 600_000],
      ["سبعمئة ألف", 700_000],
      ["سبعمائة ألف", 700_000],
      ["ثمانمئة ألف", 800_000],
      ["ثمانمائة ألف", 800_000],
      ["تسعمئة ألف", 900_000],
      ["تسعمائة ألف", 900_000],
    ];
    for (const [text, max] of cases) {
      expect(extractFromText(text).budgetMaxAed, text).toBe(max);
    }
  });

  it("keeps a higher model amount when the local parse is clearly lower", () => {
    const state = emptyState("ar");
    state.greeted = true;
    state.status = "qualifying";
    state.qualification.intent = "buy";
    state.qualification.area = "Dubai Marina";
    state.qualification.bedrooms = 1;
    state.qualification.budgetMinAed = 1_530_000;
    state.qualification.budgetMaxAed = 1_870_000;
    const turned = handleTurn({
      state,
      input: { text: "مليون وسبعمية" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971551000001",
      modelBudget: { min: 1_530_000, max: 1_870_000 },
    });
    expect(turned.result.state.qualification.budgetMaxAed).toBe(1_870_000);
    expect(turned.result.state.qualification.budgetMinAed).toBe(1_530_000);
    const refs = rankListings(turned.result.state.qualification, SEED_LISTINGS, 3).map((row) => row.listing.ref);
    expect(refs).toContain("MAR-S-1-06");
  });

  it("still stores a newly stated lower budget when the model did not extract one", () => {
    const state = emptyState();
    state.greeted = true;
    state.qualification.intent = "buy";
    state.qualification.budgetMinAed = 1_600_000;
    state.qualification.budgetMaxAed = 2_000_000;
    const turned = turn("800k", {
      state,
      input: { text: "800k" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971551000001",
    });
    expect(turned.result.state.qualification.budgetMaxAed).toBe(800_000);
    expect(turned.result.state.qualification.budgetMinAed).toBe(640_000);
  });
});

describe("plain rent budget", () => {
  it("stores ميزانيتي X بالسنة as about X", () => {
    const yearly = extractFromText("ميزانيتي ٢٠٠ ألف بالسنة");
    expect(yearly.budgetMinAed).toBe(180_000);
    expect(yearly.budgetMaxAed).toBe(220_000);
    expect(formatBudgetRange(yearly.budgetMinAed, yearly.budgetMaxAed)).toBe("about AED\u00A0200k");

    const english = extractFromText("I want to rent and my budget is 200k");
    expect(english.intent).toBe("rent");
    expect(english.budgetMinAed).toBe(180_000);
    expect(english.budgetMaxAed).toBe(220_000);
  });
});

describe("agent copy", () => {
  it("does not add an extra s after a name that already ends in s", () => {
    const matches = matchesMessage("en", [], "Layla Hassan", "Palm Crest Properties", false);
    expect(matches.text).toContain("Palm Crest Properties' list");
    expect(matches.text).not.toContain("Properties's");
    const none = noMatchMessage("en", "Layla Hassan", "Palm Crest Properties");
    expect(none.text).toContain("Palm Crest Properties' list");
    expect(none.text).not.toContain("Properties's");
    const other = matchesMessage("en", [], "Omar Farid", "Meridian", false);
    expect(other.text).toContain("Meridian's list");
  });

  it("says 1 bed and 2 beds on the agent card", () => {
    const one = emptyQualification();
    one.bedrooms = 1;
    const card = agentCard({
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971551000001",
      language: "en",
      qualification: one,
      summary: buildSummary(one),
      listings: [],
      viewingLabel: null,
      reason: "qualified",
    });
    expect(card.text).toContain("Language: English");
    expect(card.text).not.toContain("lang en");
    expect(card.text).toContain("1 bed");
    expect(card.text).not.toContain("1 beds");
    expect(buildSummary(one)).toContain("1 bed");
    expect(buildSummary(one)).not.toContain("1 beds");
    const two = emptyQualification();
    two.bedrooms = 2;
    expect(buildSummary(two)).toContain("2 beds");
  });
});

describe("model bidi", () => {
  it("wraps listing refs, prices, and phone numbers in Arabic model text", () => {
    const raw = "أقرب خيار MAR-S-1-06 في مارينا بسعر AED 1,650,000. كلم +971501112233";
    const wrapped = isolateModelRuns(raw);
    expect(wrapped).toContain(`${FSI}MAR-S-1-06${PDI}`);
    expect(wrapped).toContain(`${FSI}AED 1,650,000${PDI}`);
    expect(wrapped).toContain(`${FSI}+971501112233${PDI}`);
    expect(isolateModelRuns(wrapped)).toBe(wrapped);
    expect(isolateModelRuns("AED 1,650,000 only")).toBe("AED 1,650,000 only");
  });
});
