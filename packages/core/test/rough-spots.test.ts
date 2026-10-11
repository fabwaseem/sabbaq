import { readFileSync, readdirSync, statSync } from "fs";
import { join, resolve } from "path";
import { describe, expect, it } from "vitest";
import { FSI, PDI, paragraphDirection } from "../src/messaging/bidi";
import { agentCard, buildSummary, leadSaidLine, matchesMessage, questionMessage } from "../src/messaging/copy";
import { handleTurn } from "../src/assistant/engine";
import { extractFromText } from "../src/leads/extract";
import { latestCustomerPreview } from "../src/leads/inbox-preview";
import { leadStatusLabel } from "../src/leads/labels";
import { formatListingLine, rankListings } from "../src/listings/listings";
import { formatBudgetRange } from "../src/billing/money";
import { reconcileOptimistic } from "../src/leads/pending";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/shared/seed";
import { emptyQualification, emptyState } from "../src/shared/types";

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
  it("stores the amount the lead said instead of a coarse band", () => {
    const arabic = extractFromText("ميزانيتي حوالي مليون ومئتين ألف");
    expect(arabic.budgetMinAed).toBe(1_080_000);
    expect(arabic.budgetMaxAed).toBe(1_320_000);

    const digits = extractFromText("ميزانيتي ١.٢ مليون");
    expect(digits.budgetMaxAed).toBe(1_200_000);
    expect(digits.budgetMinAed).toBe(960_000);

    const arabicDecimal = extractFromText("ميزانيتي ١٫٢ مليون");
    expect(arabicDecimal.budgetMinAed).toBe(960_000);
    expect(arabicDecimal.budgetMaxAed).toBe(1_200_000);

    const rangeAr = extractFromText("من مليون إلى مليونين");
    expect(rangeAr.budgetMinAed).toBe(1_000_000);
    expect(rangeAr.budgetMaxAed).toBe(2_000_000);

    const rangeEn = extractFromText("budget 1-2M");
    expect(rangeEn.budgetMinAed).toBe(1_000_000);
    expect(rangeEn.budgetMaxAed).toBe(2_000_000);

    const words = extractFromText("two million");
    expect(words.budgetMinAed).toBe(1_600_000);
    expect(words.budgetMaxAed).toBe(2_000_000);

    const decimal = extractFromText("1.2 million");
    expect(decimal.budgetMaxAed).toBe(1_200_000);
    expect(decimal.budgetMinAed).toBe(960_000);

    const half = extractFromText("مليون ونص");
    expect(half.budgetMaxAed).toBe(1_500_000);
    expect(half.budgetMaxAed).toBeGreaterThan(1_400_000);

    const suffix = extractFromText("rent under 80k");
    expect(suffix.intent).toBe("rent");
    expect(suffix.budgetMinAed).toBe(64_000);
    expect(suffix.budgetMaxAed).toBe(80_000);

    const mn = extractFromText("1.2mn");
    expect(mn.budgetMaxAed).toBe(1_200_000);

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
    expect(turned.result.state.qualification.budgetMinAed).toBe(1_080_000);
    expect(turned.result.state.qualification.budgetMaxAed).toBe(1_320_000);
    expect(turned.result.state.pendingQuestion).not.toBe("budget");
    expect(turned.result.lead[0].text).not.toMatch(/كم ميزانية/);
  });

  it("keeps about/around within 10 percent and shows it in human form", () => {
    const seeded = () => {
      const state = emptyState();
      state.greeted = true;
      state.status = "qualifying";
      state.pendingQuestion = "budget";
      state.qualification.intent = "buy";
      state.qualification.budgetMinAed = 1_000_000;
      state.qualification.budgetMaxAed = 2_000_000;
      return state;
    };

    const english = turn("about 1.2 million", seeded());
    expect(english.result.state.qualification.budgetMinAed).toBe(1_080_000);
    expect(english.result.state.qualification.budgetMaxAed).toBe(1_320_000);
    expect(formatBudgetRange(1_080_000, 1_320_000)).toBe("about AED\u00A01.2m");

    const around = extractFromText("around 1.2m AED");
    expect(around.budgetMinAed).toBe(1_080_000);
    expect(around.budgetMaxAed).toBe(1_320_000);

    const arabic = turn("ميزانيتي حوالي مليون ومئتين ألف", { ...seeded(), language: "ar" });
    expect(arabic.result.state.qualification.budgetMinAed).toBe(1_080_000);
    expect(arabic.result.state.qualification.budgetMaxAed).toBe(1_320_000);

    const roughly = extractFromText("تقريبا مليون ومئتين ألف");
    expect(roughly.budgetMinAed).toBe(1_080_000);
    expect(roughly.budgetMaxAed).toBe(1_320_000);

    expect(extractFromText("1.7M").budgetMaxAed).toBe(1_700_000);
    expect(extractFromText("1.7M").budgetMinAed).toBe(1_360_000);
    expect(extractFromText("3.5M").budgetMaxAed).toBe(3_500_000);
    expect(extractFromText("3.5M").budgetMinAed).toBe(2_800_000);
    expect(extractFromText("75k")).toMatchObject({ budgetMinAed: 60_000, budgetMaxAed: 75_000 });
    expect(extractFromText("160k/yr")).toMatchObject({ budgetMinAed: 128_000, budgetMaxAed: 160_000 });
    expect(formatBudgetRange(1_000_000, 1_500_000)).toBe("AED\u00A01m–1.5m");

    const tapped = handleTurn({
      state: emptyState(),
      input: { text: "AED 1–2m", selectionId: "budget:1_2m" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971551000001",
    });
    expect(tapped.result.state.qualification.budgetMinAed).toBe(1_000_000);
    expect(tapped.result.state.qualification.budgetMaxAed).toBe(2_000_000);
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
    expect(line).toContain(`${FSI}JVC${PDI}`);
    expect(line).toContain(`${FSI}Palm Vista Tower${PDI}`);
    expect(line).toContain(`${FSI}JVC-S-2-01${PDI}`);
    expect(line).toContain(`${FSI}AED\u00A01,150,000${PDI}`);
    expect(line.startsWith(`• ${FSI}JVC${PDI} · ${FSI}Palm Vista Tower${PDI} · ${FSI}JVC-S-2-01${PDI}`)).toBe(true);
    expect(line).not.toContain("Palm Vista Tower, JVC");
    expect(line).toContain("غرفتين نوم");
    expect(line).toContain("حمامين");
    expect(line).toContain("مفروشة");
    expect(line).toContain("قدم مربع");
    expect(line).not.toMatch(/sqft|\bbath\b|Furnished/);
    const order = ["•", "JVC", "Palm Vista Tower", "JVC-S-2-01", "غرفتين", "حمامين", "مفروشة", "قدم مربع", "1,150,000"];
    const indexes = order.map((part) => line.indexOf(part));
    expect(indexes.every((index) => index >= 0)).toBe(true);
    expect([...indexes].sort((a, b) => a - b)).toEqual(indexes);
    expect(paragraphDirection(line)).toBe("rtl");
  });

  it("leads an Arabic listing with the area, then isolated name and ref", () => {
    const marina = SEED_LISTINGS.find((listing) => listing.ref === "MAR-S-1-06");
    expect(marina).toBeTruthy();
    const line = formatListingLine(marina!, "ar");
    expect(line.startsWith(`• دبي مارينا · ${FSI}Marina Crest Residences${PDI} · ${FSI}MAR-S-1-06${PDI}`)).toBe(true);
    expect(line).toContain(`${FSI}AED\u00A01,650,000${PDI}`);
    expect(line).not.toContain("Marina Crest Residences,");
    expect(line).not.toContain(" - ");
    expect(paragraphDirection(line)).toBe("rtl");
  });

  it("isolates the agent name so Arabic waw does not glue to it", () => {
    const ranked = rankListings(
      { ...emptyQualification(), intent: "buy", area: "JVC", bedrooms: 2, budgetMinAed: 1_000_000, budgetMaxAed: 2_000_000 },
      SEED_LISTINGS,
      3,
    );
    const text = matchesMessage("ar", ranked, "Layla Hassan", "Palm Crest Properties", false).text;
    expect(text).toContain(`و${FSI}Layla Hassan${PDI}`);
    expect(text).not.toContain(`و ${FSI}Layla Hassan${PDI}`);
    expect(text).not.toContain("وLayla");
    expect(text).toContain(`${FSI}Palm Crest Properties${PDI}:`);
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
      leadQuote: "أبي شقة للسكن في جميرا",
      listings: [jvc],
      viewingLabel: null,
      reason: "qualified",
    });
    const summaryLine = card.text.split("\n").find((line) => line.startsWith("Summary:"));
    expect(summaryLine).toBe(`Summary: ${summary}`);
    expect(summaryLine).not.toMatch(/[\u0600-\u06FF]/);
    expect(card.text).toContain(`Lead said: ${FSI}أبي شقة للسكن في جميرا${PDI}`);
    expect(leadSaidLine("للسكن")).toBeNull();
    expect(leadSaidLine("Viewing requested: tomorrow at 16:00 GST")).toBeNull();
    expect(leadSaidLine("2 bed in JVC, cash")).toBe("Lead said: 2 bed in JVC, cash");
    expect(card.text).toContain("Language: Arabic");
    expect(card.text).not.toContain("lang ar");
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

    expect(leadSaidLine("Voice note: للسكن Understood from a voice note.")).toBeNull();
    const spoken = leadSaidLine("Voice note: أبي شقة غرفتين في جميرا Understood from a voice note.");
    expect(spoken).toContain("أبي شقة غرفتين في جميرا");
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
    expect(arabic.text).toContain("هل للسكن أم للاستثمار؟");
    expect(arabic.text).not.toContain("هل السكن");
    expect(arabic.interactive).toEqual({
      kind: "buttons",
      buttons: [
        { id: "purpose:live", title: "للسكن" },
        { id: "purpose:invest", title: "للاستثمار" },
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
