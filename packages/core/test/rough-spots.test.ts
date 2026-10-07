import { readFileSync, readdirSync, statSync } from "fs";
import { join, resolve } from "path";
import { describe, expect, it } from "vitest";
import { FSI, PDI, paragraphDirection } from "../src/bidi";
import { agentCard, buildSummary, leadSaidLine, matchesMessage, questionMessage } from "../src/copy";
import { handleTurn } from "../src/engine";
import { extractFromText } from "../src/extract";
import { latestCustomerPreview } from "../src/inbox-preview";
import { leadStatusLabel } from "../src/labels";
import { formatListingLine, rankListings } from "../src/listings";
import { reconcileOptimistic } from "../src/pending";
import { budgetFromId } from "../src/qualification";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/seed";
import { emptyQualification, emptyState } from "../src/types";

const band12 = budgetFromId("1_2m", "buy");

function turn(text: string, state = emptyState()) {
  return handleTurn({
    state,
    input: { text },
    listings: SEED_LISTINGS,
    agents: SEED_AGENTS,
    rrCursor: 0,
    brokerageName: "Palm Crest Properties",
    leadPhone: "+971551000001",
  });
}

describe("spoken budgets", () => {
  it("maps Arabic 1.2 million, ranges, suffixes, and English words onto budget bands", () => {
    const arabic = extractFromText("ميزانيتي حوالي مليون ومئتين ألف");
    expect(arabic.budgetMinAed).toBe(band12?.min);
    expect(arabic.budgetMaxAed).toBe(band12?.max);

    const digits = extractFromText("ميزانيتي ١.٢ مليون");
    expect(digits.budgetMaxAed).toBe(2_000_000);

    const arabicDecimal = extractFromText("ميزانيتي ١٫٢ مليون");
    expect(arabicDecimal.budgetMinAed).toBe(1_000_000);

    const rangeAr = extractFromText("من مليون إلى مليونين");
    expect(rangeAr.budgetMinAed).toBe(1_000_000);
    expect(rangeAr.budgetMaxAed).toBe(2_000_000);

    const rangeEn = extractFromText("budget 1-2M");
    expect(rangeEn.budgetMinAed).toBe(1_000_000);
    expect(rangeEn.budgetMaxAed).toBe(2_000_000);

    const words = extractFromText("two million");
    expect(words.budgetMinAed).toBe(1_000_000);
    expect(words.budgetMaxAed).toBe(2_000_000);

    const decimal = extractFromText("1.2 million");
    expect(decimal.budgetMaxAed).toBe(2_000_000);

    const half = extractFromText("مليون ونص");
    expect(half.budgetMaxAed).toBeGreaterThan(1_400_000);

    const suffix = extractFromText("rent under 80k");
    expect(suffix.intent).toBe("rent");
    expect(suffix.budgetMinAed).toBe(0);
    expect(suffix.budgetMaxAed).toBe(80_000);

    const mn = extractFromText("1.2mn");
    expect(mn.budgetMaxAed).toBe(2_000_000);

    expect(extractFromText("2 bed in JVC").budgetMaxAed).toBeNull();
    expect(extractFromText("2 bed in JVC").bedrooms).toBe(2);
  });

  it("accepts the Arabic budget instead of asking it again", () => {
    const state = emptyState("ar");
    state.greeted = true;
    state.status = "qualifying";
    state.pendingQuestion = "budget";
    state.qualification.intent = "buy";
    const turned = turn("ميزانيتي حوالي مليون ومئتين ألف", state);
    expect(turned.result.state.qualification.budgetMinAed).toBe(1_000_000);
    expect(turned.result.state.qualification.budgetMaxAed).toBe(2_000_000);
    expect(turned.result.state.pendingQuestion).not.toBe("budget");
    expect(turned.result.lead[0].text).not.toMatch(/كم ميزانية/);
  });

  it("maps about/around onto the band that contains the amount, not a ceiling at that amount", () => {
    const seeded = () => {
      const state = emptyState();
      state.greeted = true;
      state.status = "qualifying";
      state.pendingQuestion = "budget";
      state.qualification.intent = "buy";
      state.qualification.budgetMinAed = 1_000_000;
      state.qualification.budgetMaxAed = 1_200_000;
      return state;
    };

    const english = turn("about 1.2 million", seeded());
    expect(english.result.state.qualification.budgetMinAed).toBe(band12?.min);
    expect(english.result.state.qualification.budgetMaxAed).toBe(band12?.max);
    expect(english.result.state.qualification.budgetMaxAed).not.toBe(1_200_000);

    const around = turn("budget around 1.2 million", seeded());
    expect(around.result.state.qualification.budgetMaxAed).toBeGreaterThan(1_200_000);

    const arabic = turn("ميزانيتي حوالي مليون ومئتين ألف", { ...seeded(), language: "ar" });
    expect(arabic.result.state.qualification.budgetMinAed).toBe(1_000_000);
    expect(arabic.result.state.qualification.budgetMaxAed).toBe(2_000_000);

    const roughly = extractFromText("تقريبا مليون ومئتين ألف");
    expect(roughly.budgetMinAed).toBeLessThan(1_200_000);
    expect(roughly.budgetMaxAed).toBeGreaterThan(1_200_000);

    const two = extractFromText("about 2 million");
    expect(two.budgetMinAed).toBeLessThan(2_000_000);
    expect(two.budgetMaxAed).toBeGreaterThan(2_000_000);
  });
});

describe("general availability", () => {
  it("qualifies a bedroom and area enquiry that names no listing", () => {
    const english = turn("Is the JVC 2 bed still available?");
    expect(english.result.lead[0].text).not.toMatch(/not on it|didn't find|did not find/i);
    expect(english.result.lead[0].text).toMatch(/buy or rent/i);
    expect(english.result.state.qualification.area).toBe("JVC");
    expect(english.result.state.qualification.bedrooms).toBe(2);

    const arabic = turn("هل الشقة غرفتين في JVC لا تزال متاحة؟");
    expect(arabic.result.lead[0].text).not.toContain("ما لقيت هذا العقار");
    expect(arabic.result.lead[0].text).toMatch(/شراء|إيجار/);
    expect(arabic.result.state.qualification.bedrooms).toBe(2);
    expect(arabic.result.state.qualification.area).toBe("JVC");
  });

  it("still says a listing id is missing when the reference is not on the list", () => {
    const missed = turn("Is JVC-S-9-99 still available?");
    expect(missed.result.lead[0].text).toMatch(/not on it/);
  });
});

describe("arabic listing lines and agent card", () => {
  const jvc = SEED_LISTINGS[0];

  it("keeps Latin runs in order and uses Arabic labels", () => {
    const line = formatListingLine(jvc, "ar");
    expect(line).toContain(`${FSI}JVC-S-2-01${PDI}`);
    expect(line).toContain(`${FSI}Demo Tower, JVC${PDI}`);
    expect(line).toContain(`${FSI}AED 1,150,000${PDI}`);
    expect(line.startsWith(`• ${FSI}JVC-S-2-01${PDI}`)).toBe(true);
    expect(line).toContain("غرفتين نوم");
    expect(line).toContain("حمامين");
    expect(line).toContain("مفروشة");
    expect(line).toContain("قدم مربع");
    expect(line).not.toMatch(/sqft|\bbath\b|Furnished/);
    const order = ["•", "JVC-S-2-01", "Demo Tower, JVC", "غرفتين", "حمامين", "مفروشة", "قدم مربع", "1,150,000"];
    const indexes = order.map((part) => line.indexOf(part));
    expect(indexes.every((index) => index >= 0)).toBe(true);
    expect([...indexes].sort((a, b) => a - b)).toEqual(indexes);
    expect(paragraphDirection(line)).toBe("rtl");
  });

  it("isolates the agent name so Arabic waw does not glue to it", () => {
    const ranked = rankListings(
      { ...emptyQualification(), intent: "buy", area: "JVC", bedrooms: 2, budgetMinAed: 1_000_000, budgetMaxAed: 2_000_000 },
      SEED_LISTINGS,
      3,
    );
    const text = matchesMessage("ar", ranked, "Layla Hassan", "Palm Crest Properties", false).text;
    expect(text).toContain(`و ${FSI}Layla Hassan${PDI}`);
    expect(text).not.toContain("وLayla");
    expect(text).toContain(`${FSI}Palm Crest Properties${PDI}`);
    const listingLines = text.split("\n").filter((line) => line.startsWith("•"));
    expect(listingLines.length).toBeGreaterThan(1);
    expect(listingLines[0]).toContain("JVC-S-2-01");
    expect(listingLines[1]).toContain("بديل");
    const first = text.indexOf("•");
    const second = text.indexOf("•", first + 1);
    expect(text.slice(first, second)).toContain("\n\n");
  });

  it("keeps the English hand-off card LTR with a normalized Cash value", () => {
    const qualification = emptyQualification();
    qualification.intent = "buy";
    qualification.financing = "cash";
    qualification.purpose = "live";
    qualification.area = "JVC";
    const summary = buildSummary(qualification);
    expect(summary).toContain("Cash");
    expect(summary).toContain("to live in");
    expect(summary).not.toMatch(/\bcash\b/);
    expect(summary).not.toMatch(/[\u0600-\u06FF]/);
    const card = agentCard({
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971551000001",
      language: "ar",
      qualification,
      summary,
      leadQuote: "للسكن",
      listings: [jvc],
      viewingLabel: null,
      reason: "qualified",
    });
    const summaryLine = card.text.split("\n").find((line) => line.startsWith("Summary:"));
    expect(summaryLine).toBe(`Summary: ${summary}`);
    expect(summaryLine).not.toMatch(/[\u0600-\u06FF]/);
    expect(card.text).toContain(`Lead said: ${FSI}للسكن${PDI}`);
    expect(leadSaidLine("Viewing requested: tomorrow at 16:00 GST")).toBeNull();
    expect(leadSaidLine("2 bed in JVC, cash")).toBe("Lead said: 2 bed in JVC, cash");
    expect(card.text.startsWith("New lead")).toBe(true);
    expect(paragraphDirection(card.text)).toBe("ltr");
  });
});

describe("agent update card", () => {
  it("omits Lead said when the only text is a system viewing request", () => {
    const state = emptyState();
    state.greeted = true;
    state.status = "handed_off";
    state.handoffSent = true;
    state.handoffReason = "qualified";
    state.agentId = "agent_layla";
    state.agentName = "Layla Hassan";
    state.qualification.intent = "buy";
    state.qualification.budgetMinAed = 1_000_000;
    state.qualification.budgetMaxAed = 2_000_000;
    state.qualification.area = "JVC";
    state.qualification.bedrooms = 2;
    state.qualification.timeline = "this_month";
    state.qualification.financing = "cash";
    state.qualification.purpose = "live";

    const booked = handleTurn({
      state,
      input: { text: "Tomorrow 16:00", selectionId: "slot:tomorrow_16" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971551000001",
    });
    const card = booked.result.agent.map((message) => message.text).join("\n");
    expect(card).toContain("tomorrow at 16:00 GST");
    expect(card.split("\n").some((line) => line.startsWith("Lead said:"))).toBe(false);
    expect(card).not.toMatch(/Lead said:.*Viewing requested/i);

    const spoken = leadSaidLine("Voice note: للسكن Understood from a voice note.");
    expect(spoken).toContain("للسكن");
    expect(spoken).not.toMatch(/Voice note:|Understood from a voice note/);
  });
});

describe("live or invest", () => {
  it("asks buyers in English and Arabic with tap options", () => {
    const ready = emptyQualification();
    ready.intent = "buy";
    ready.budgetMaxAed = 2_000_000;
    ready.area = "JVC";
    ready.bedrooms = 2;
    ready.timeline = "this_month";
    ready.financing = "cash";

    const english = questionMessage("purpose", "en", ready, "Palm Crest Properties", false);
    expect(english.text).toMatch(/live in|investment/i);
    expect(english.interactive).toEqual({
      kind: "buttons",
      buttons: [
        { id: "purpose:live", title: "To live in" },
        { id: "purpose:invest", title: "Investment" },
      ],
    });

    const arabic = questionMessage("purpose", "ar", ready, "Palm Crest Properties", false);
    expect(arabic.text).toMatch(/للسكن|استثمار/);
    expect(arabic.interactive).toEqual({
      kind: "buttons",
      buttons: [
        { id: "purpose:live", title: "للسكن" },
        { id: "purpose:invest", title: "استثمار" },
      ],
    });

    const state = emptyState("ar");
    state.greeted = true;
    state.status = "qualifying";
    state.qualification = ready;
    const asked = turn("تمام", state);
    expect(asked.result.state.pendingQuestion).toBe("purpose");
    expect(asked.result.lead[0].interactive?.kind).toBe("buttons");

    const picked = handleTurn({
      state: asked.result.state,
      input: { text: "للسكن", selectionId: "purpose:live" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971551000001",
    });
    expect(picked.result.state.qualification.purpose).toBe("live");
    expect(picked.result.state.pendingQuestion).toBeNull();
  });
});

describe("bedroom filter", () => {
  it("returns the requested size first and labels nearby sizes only when fewer than 3 match", () => {
    const q = emptyQualification();
    q.intent = "buy";
    q.area = "JVC";
    q.bedrooms = 2;
    q.budgetMinAed = 1_000_000;
    q.budgetMaxAed = 2_000_000;
    const ranked = rankListings(q, SEED_LISTINGS, 3);
    expect(ranked[0].listing.ref).toBe("JVC-S-2-01");
    expect(ranked[0].alternative).toBe(false);
    expect(ranked.slice(1).every((row) => row.alternative && row.listing.bedrooms !== 2)).toBe(true);
    const jvcOnly = rankListings(
      q,
      SEED_LISTINGS.filter((listing) => listing.community === "JVC" && listing.purpose === "sale"),
      3,
    );
    expect(jvcOnly.map((row) => row.listing.ref)).toEqual(["JVC-S-2-01", "JVC-S-1-02", "JVC-S-ST-03"]);
    expect(jvcOnly[0].alternative).toBe(false);
    expect(jvcOnly.slice(1).every((row) => row.alternative)).toBe(true);
    const text = matchesMessage("en", jvcOnly, "Layla Hassan", "Palm Crest Properties", false).text;
    expect(text).toContain("JVC-S-2-01");
    expect(text).toContain("Alternative ·");
    expect(text.split("\n").find((line) => line.includes("JVC-S-ST-03"))).toMatch(/^Alternative/);
    expect(text.split("\n").find((line) => line.includes("JVC-S-2-01"))).not.toMatch(/^Alternative/);

    const many = [0, 1, 2, 3].map((index) => ({
      ...SEED_LISTINGS[0],
      ref: `JVC-S-2-1${index}`,
      bedrooms: 2,
      priceAed: 1_100_000 + index,
    }));
    many.push({ ...SEED_LISTINGS[2], ref: "JVC-S-ST-99" });
    const exact = rankListings(q, many, 3);
    expect(exact).toHaveLength(3);
    expect(exact.every((row) => row.listing.bedrooms === 2 && !row.alternative)).toBe(true);
  });
});

describe("inbox preview, status labels, optimistic send", () => {
  it("previews the latest lead or bot message, not the agent card", () => {
    const preview = latestCustomerPreview([
      { audience: "agent", body: "New lead — Palm Crest Properties" },
      { audience: "manager", body: "SLA alert" },
      { audience: "lead", body: "ميزانيتي حوالي مليون" },
      { audience: "lead", body: "older" },
    ]);
    expect(preview?.body).toBe("ميزانيتي حوالي مليون");
    expect(latestCustomerPreview([{ audience: "agent", body: "card" }])).toBeNull();
  });

  it("shows human status labels", () => {
    expect(leadStatusLabel("new")).toBe("New");
    expect(leadStatusLabel("qualifying")).toBe("Qualifying");
    expect(leadStatusLabel("qualified")).toBe("Qualified");
    expect(leadStatusLabel("handed_off")).toBe("Handed off");
    expect(leadStatusLabel("viewing_booked")).toBe("Viewing booked");
    expect(leadStatusLabel("lost")).toBe("Lost");
    expect(leadStatusLabel("follow_up")).toBe("Follow Up");
  });

  it("drops an optimistic bubble once the server has the same lead message", () => {
    const pending = [
      { audience: "lead", direction: "in", body: "Is the JVC 2 bed still available?" },
      { audience: "lead", direction: "in", body: "still typing" },
    ];
    const server = [{ audience: "lead", direction: "in", body: "Is the JVC 2 bed still available?" }];
    expect(reconcileOptimistic(pending, server).map((item) => item.body)).toEqual(["still typing"]);
  });
});

describe("visible product name", () => {
  it("does not render the internal name in the desk UI", () => {
    const root = resolve(__dirname, "../../../apps/web/src");
    const files = walk(root).filter((file) => !file.endsWith(".css"));
    const hits = files.filter((file) => /\bAwwal\b|\bAWWAL\b/.test(readFileSync(file, "utf8")));
    expect(hits).toEqual([]);
    const card = readFileSync(join(root, "app/(desk)/leads/[id]/page.tsx"), "utf8");
    expect(card).toContain("paragraphDirection(card.body)");
    expect(card).not.toContain("hasArabic");
  });
});

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, acc);
    else if (/\.(tsx|ts)$/.test(entry)) acc.push(path);
  }
  return acc;
}
