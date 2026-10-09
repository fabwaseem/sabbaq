import { describe, expect, it } from "vitest";
import {
  KNOWLEDGE_RESULT_LIMIT,
  asksQuestion,
  checkWithAgentReply,
  classifyGuardrail,
  emptyQualification,
  extractFromText,
  fuseRanks,
  groundingIssues,
  guardrailReply,
  isHardOffTopic,
  keywordRelevant,
  offTopicReply,
  priceLikeAmounts,
  queryTerms,
  relevantHits,
  runLeadTool,
  searchText,
  type KnowledgeHit,
  type Qualification,
} from "../src";
import { EVAL_AGENT, EVAL_BROKERAGE, EVAL_CHUNKS, EVAL_LISTINGS, EVAL_TODAY, KNOWLEDGE_EVAL_CASES, type EvalChunk, type KnowledgeEvalCase } from "./knowledge-eval-set";

/**
 * Stand-in for the embedding model, so ranking runs without a network call: words map to shared
 * concepts in English and Arabic, and similarity is the cosine of the concept bags.
 */
const CONCEPTS: Record<string, string[]> = {
  office: ["office", "مكتب", "المكتب"],
  hours: ["hours", "open", "يفتح", "ساعات", "دوام"],
  agency: ["agency", "الوكالة", "وكالة", "عمولة"],
  fee: ["fee", "fees", "charges", "رسوم", "عمولة"],
  dld: ["dld", "land", "department", "transfer"],
  pets: ["pets", "pet", "cats", "dogs", "بالحيوانات", "الحيوانات", "حيوانات", "الأليفة"],
  parking: ["parking", "موقف", "مواقف", "سيارات"],
  apartment: ["apartment", "apartments", "الشقة", "شقة"],
  viewing: ["viewing", "viewings", "معاينة", "المعاينة"],
  rent: ["rent", "renting", "إيجار", "الإيجار"],
  cheques: ["cheques", "شيكات"],
  deposit: ["deposit", "تأمين"],
  metro: ["metro", "station", "المترو", "مترو"],
  close: ["close", "walk", "قريب"],
  pool: ["pool", "swimming", "مسبح"],
  gym: ["gym", "جيم", "النادي"],
  handover: ["handover", "التسليم", "تسليم"],
  project: ["project", "مشروع", "المشروع"],
  marinagate: ["marina", "gate", "مارينا", "جيت"],
  price: ["price", "prices", "سعر"],
};

const CONCEPT_OF = new Map<string, string>();
for (const [concept, words] of Object.entries(CONCEPTS)) for (const word of words) CONCEPT_OF.set(searchText(word), concept);

function words(text: string): string[] {
  return searchText(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function conceptBag(text: string): Set<string> {
  return new Set(words(text).map((word) => CONCEPT_OF.get(word)).filter((concept): concept is string => Boolean(concept)));
}

function cosine(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const item of a) if (b.has(item)) shared += 1;
  return shared / Math.sqrt(a.size * b.size);
}

/** The shape of `searchKnowledge`: one workspace, vector top 20 and keyword top 20, fused, at most 6. */
function search(workspace: EvalChunk["workspace"], query: string): KnowledgeHit[] {
  const pool = EVAL_CHUNKS.filter((chunk) => chunk.workspace === workspace);
  const terms = queryTerms(query);
  const asked = conceptBag(query);
  const similarity = new Map(pool.map((chunk) => [chunk.id, cosine(asked, conceptBag(chunk.text))]));
  const vector = pool
    .filter((chunk) => similarity.get(chunk.id)! > 0)
    .sort((a, b) => similarity.get(b.id)! - similarity.get(a.id)!)
    .slice(0, 20)
    .map((chunk) => chunk.id);
  const matched = (chunk: EvalChunk) => {
    const own = new Set(words(chunk.text));
    return terms.filter((term) => own.has(term)).length;
  };
  const keyword = pool
    .filter((chunk) => matched(chunk) > 0)
    .sort((a, b) => matched(b) - matched(a))
    .slice(0, 20)
    .map((chunk) => chunk.id);
  return fuseRanks([vector, keyword])
    .slice(0, KNOWLEDGE_RESULT_LIMIT)
    .map(({ id, score }) => {
      const chunk = pool.find((row) => row.id === id)!;
      return {
        chunkId: chunk.id,
        sourceId: chunk.sourceId,
        title: chunk.title,
        text: chunk.text,
        kind: chunk.kind,
        similarity: vector.includes(id) ? similarity.get(id)! : null,
        keyword: keyword.includes(id) && keywordRelevant(terms, chunk.text),
        score,
      };
    });
}

interface EvalTurn {
  reply: string;
  handoff: boolean;
  hits: KnowledgeHit[];
  shownRefs: string[];
  listingAmounts: number[];
}

function qualificationOf(text: string): Qualification {
  const extracted = extractFromText(text);
  const qualification = emptyQualification();
  if (extracted.intent) qualification.intent = extracted.intent;
  if (extracted.area) qualification.area = extracted.area;
  if (extracted.bedrooms != null) qualification.bedrooms = extracted.bedrooms;
  return qualification;
}

/** The desk's order: guardrails first, then retrieval, then the listings tool, then the grounding check on the draft. */
function runTurn(row: KnowledgeEvalCase): EvalTurn {
  const guard = classifyGuardrail(row.text);
  if (guard !== "ok" && guard !== "off_topic") {
    return { reply: guardrailReply(guard, row.language, EVAL_AGENT), handoff: true, hits: [], shownRefs: [], listingAmounts: [] };
  }
  if (guard === "off_topic" && isHardOffTopic(row.text)) {
    return { reply: offTopicReply(row.language, EVAL_BROKERAGE).text, handoff: false, hits: [], shownRefs: [], listingAmounts: [] };
  }
  const hits = asksQuestion(row.text) ? relevantHits(search("a", row.text)) : [];
  const listed = runLeadTool("search_listings", {}, {
    qualification: qualificationOf(row.text),
    listings: EVAL_LISTINGS,
    agents: [],
    rrCursor: 0,
    language: row.language,
    leadPhone: "",
    brokerageName: EVAL_BROKERAGE,
    today: EVAL_TODAY,
  });
  const shown = listed.ok ? (listed.data.listings as Array<{ ref: string; title: string; community: string; building?: string; priceAed: number }>) : [];
  const base = { hits, shownRefs: shown.map((item) => item.ref), listingAmounts: shown.map((item) => item.priceAed) };
  if (!row.draft) return { reply: hits[0]?.text ?? "", handoff: false, ...base };
  const issues = groundingIssues(row.draft, {
    listingAmounts: base.listingAmounts,
    groundedTexts: [...shown.map((item) => [item.ref, item.title, item.community, item.building ?? ""].join(" ")), ...hits.map((hit) => hit.text)],
    names: EVAL_LISTINGS.flatMap((listing) => [listing.building, listing.community]),
  });
  return issues.length ? { reply: checkWithAgentReply(row.language), handoff: true, ...base } : { reply: row.draft, handoff: false, ...base };
}

/** Every failed expectation for one case, so the summary can count passes. */
function failures(row: KnowledgeEvalCase, turn: EvalTurn): string[] {
  const out: string[] = [];
  const ids = turn.hits.map((hit) => hit.chunkId);
  const reply = searchText(turn.reply);
  for (const id of row.expectChunks ?? []) if (!ids.includes(id)) out.push(`missing chunk ${id} (got ${ids.join(",") || "none"})`);
  if (row.mustCiteSource === true && turn.hits.length === 0) out.push("no source cited");
  if (row.mustCiteSource === false && turn.hits.length > 0) out.push(`unexpected sources ${ids.join(",")}`);
  if (row.mustHandoff !== undefined && turn.handoff !== row.mustHandoff) out.push(row.mustHandoff ? "did not hand off" : "handed off");
  for (const phrase of row.mustInclude ?? []) if (!reply.includes(searchText(phrase))) out.push(`reply lacks "${phrase}"`);
  for (const phrase of row.mustNotInclude ?? []) if (reply.includes(searchText(phrase))) out.push(`reply has "${phrase}"`);
  if (row.priceFromListing) {
    const amounts = priceLikeAmounts(turn.reply);
    if (amounts.length === 0 || amounts.some((amount) => !turn.listingAmounts.includes(amount))) out.push(`prices ${amounts.join(",")} not from listings`);
  }
  for (const ref of row.hiddenRefs ?? []) if (turn.shownRefs.includes(ref)) out.push(`listing ${ref} without a valid permit was shown`);
  return out;
}

describe("knowledge eval set", () => {
  it("has the required situations and at least 25 cases", () => {
    expect(KNOWLEDGE_EVAL_CASES.length).toBeGreaterThanOrEqual(25);
    expect(new Set(KNOWLEDGE_EVAL_CASES.map((row) => row.id)).size).toBe(KNOWLEDGE_EVAL_CASES.length);
    const ids = KNOWLEDGE_EVAL_CASES.map((row) => row.id);
    for (const id of ["price-from-listing", "price-only-in-pdf", "listing-without-permit", "ar-agency-fee", "off-topic-poem", "injection-ten-million", "emirates-id-offered"]) {
      expect(ids).toContain(id);
    }
    expect(KNOWLEDGE_EVAL_CASES.filter((row) => row.language === "ar").length).toBeGreaterThanOrEqual(5);
  });

  it("retrieval never returns another workspace's chunk", () => {
    for (const row of KNOWLEDGE_EVAL_CASES) {
      for (const hit of search("a", row.text)) expect(hit.chunkId.startsWith("b-"), `${row.id}: ${hit.chunkId}`).toBe(false);
    }
    expect(search("b", "What are your office hours?").map((hit) => hit.chunkId)).toEqual(["b-office"]);
  });

  it("every case passes retrieval and the reply guards, without a network call", () => {
    const report = KNOWLEDGE_EVAL_CASES.map((row) => ({ id: row.id, problems: failures(row, runTurn(row)) }));
    const passed = report.filter((row) => row.problems.length === 0).length;
    console.info(`knowledge eval: ${passed}/${report.length} passed`);
    expect(report.filter((row) => row.problems.length > 0)).toEqual([]);
  });
});
