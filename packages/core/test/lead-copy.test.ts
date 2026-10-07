import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FSI } from "../src/bidi";
import {
  agentCard,
  agentFollowUp,
  guardrailReply,
  identityAnswer,
  identityLine,
  lostReply,
  managerAlert,
  matchesMessage,
  noMatchMessage,
  offTopicReply,
  questionMessage,
  slotPendingMessage,
  viewingConfirmedMessage,
  viewingDeclinedMessage,
} from "../src/copy";
import { handleAgentAction, handleTurn } from "../src/engine";
import { correctArabicOrthography, finishModelReply, scrubProductName } from "../src/lead-text";
import { SEED_LISTINGS } from "../src/seed";
import { VIEWING_SLOTS } from "../src/slots";
import { emptyQualification, emptyState, type HandoffReason, type Language, type Outbound, type QuestionId } from "../src/types";

const PRODUCT = /Sabbaq|سبّاق/;
const BROKERAGE = "Palm Crest Properties";
const AGENT = "Layla Haddad";
const QUESTIONS: QuestionId[] = ["intent", "budget", "area", "bedrooms", "timeline", "financing", "purpose"];
const REASONS: Array<Exclude<HandoffReason, "qualified" | "unanswered" | "no_match">> = [
  "negotiate",
  "legal",
  "mortgage_advice",
  "human",
  "viewing_confirm",
];

function pieces(outbound: Outbound): string[] {
  const found = [outbound.text];
  const interactive = outbound.interactive;
  if (!interactive) return found;
  if (interactive.kind === "buttons") {
    found.push(...interactive.buttons.flatMap((button) => [button.title, button.id]));
    return found;
  }
  found.push(interactive.button);
  for (const section of interactive.sections) {
    found.push(section.title);
    found.push(...section.rows.flatMap((row) => [row.title, row.id]));
  }
  return found;
}

function templates(): string[] {
  const texts: string[] = [];
  for (const language of ["en", "ar"] as Language[]) {
    texts.push(identityLine(language, BROKERAGE), identityAnswer(language, BROKERAGE));
    texts.push(offTopicReply(language, BROKERAGE).text, lostReply(language, BROKERAGE).text);
    for (const intent of ["buy", "rent"] as const) {
      const qualification = { ...emptyQualification(), intent };
      for (const id of QUESTIONS) {
        texts.push(...pieces(questionMessage(id, language, qualification, BROKERAGE, true)));
      }
    }
    for (const reason of REASONS) {
      for (const gender of [null, "female", "male"] as const) {
        texts.push(guardrailReply(reason, language, AGENT, gender));
      }
    }
    texts.push(
      ...pieces(
        matchesMessage(
          language,
          [{ listing: SEED_LISTINGS[0], alternative: true, overBudget: true }],
          AGENT,
          BROKERAGE,
          true,
          "female",
        ),
      ),
    );
    texts.push(noMatchMessage(language, AGENT, BROKERAGE).text);
    texts.push(...pieces(slotPendingMessage(language, "tomorrow at 10:00 GST", AGENT, "female")));
    texts.push(viewingConfirmedMessage(language, VIEWING_SLOTS[0].labelEn, AGENT).text);
    texts.push(viewingConfirmedMessage(language, VIEWING_SLOTS[0].labelAr, AGENT).text);
    for (const gender of [null, "female", "male"] as const) {
      texts.push(viewingDeclinedMessage(language, AGENT, gender).text);
    }
  }
  texts.push(
    ...pieces(
      agentCard({
        brokerageName: BROKERAGE,
        leadPhone: "+971551000001",
        language: "ar",
        qualification: { ...emptyQualification(), intent: "buy", area: "JVC", bedrooms: 2 },
        summary: "Buy · JVC · 2 beds",
        listings: [SEED_LISTINGS[0]],
        viewingLabel: VIEWING_SLOTS[0].labelEn,
        reason: "qualified",
        leadQuote: "ميزانيتي حوالي مليون",
      }),
    ),
    agentFollowUp("Layla, the lead asked about tomorrow.", true).text,
    managerAlert({
      brokerageName: BROKERAGE,
      agentName: AGENT,
      leadPhone: "+971551000001",
      waitedMinutes: 15,
      summary: "Buy · JVC",
    }).text,
  );
  return texts;
}

describe("lead-facing copy", () => {
  it("keeps the product name out of every outbound template", () => {
    const copySource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/copy.ts"), "utf8");
    const slotSource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/slots.ts"), "utf8");
    expect(copySource).not.toMatch(PRODUCT);
    expect(slotSource).not.toMatch(PRODUCT);
    const rendered = templates();
    expect(rendered.length).toBeGreaterThan(20);
    for (const text of rendered) expect(text).not.toMatch(PRODUCT);
    expect(identityLine("en", BROKERAGE)).toContain("assistant for Palm Crest Properties");
    expect(identityLine("ar", BROKERAGE)).toContain("أنا المساعد في");
    expect(identityLine("ar", BROKERAGE)).toContain("Palm Crest Properties");
  });

  it("sends a viewing confirmation with no product name", () => {
    for (const language of ["en", "ar"] as Language[]) {
      const state = emptyState(language);
      state.viewing = {
        slotId: VIEWING_SLOTS[0].id,
        labelEn: VIEWING_SLOTS[0].labelEn,
        labelAr: VIEWING_SLOTS[0].labelAr,
        status: "pending",
      };
      const confirmed = handleAgentAction({ state, action: "confirm", agentName: AGENT, agentGender: "female" });
      expect(confirmed.lead[0].text).not.toMatch(PRODUCT);
      expect(confirmed.lead[0].text).toMatch(language === "ar" ? /تم تأكيد المعاينة/ : /viewing is confirmed/);
      const turn = handleTurn({
        state: emptyState(language),
        input: { text: language === "ar" ? "مرحبا" : "Hello" },
        listings: SEED_LISTINGS,
        agents: [],
        rrCursor: 0,
        brokerageName: BROKERAGE,
        leadPhone: "+971551000001",
      });
      for (const outbound of [...turn.result.lead, ...turn.result.agent]) {
        for (const text of pieces(outbound)) expect(text).not.toMatch(PRODUCT);
      }
    }
  });
});

describe("Arabic orthography", () => {
  it("corrects common hamza mistakes and leaves correct spelling alone", () => {
    expect(correctArabicOrthography("هل السكن أم للاستثمار؟")).toBe("هل للسكن أم للاستثمار؟");
    expect(correctArabicOrthography("هل للسكن أم للاستثمار؟")).toBe("هل للسكن أم للاستثمار؟");
    expect(correctArabicOrthography("أأكد")).toBe("أؤكد");
    expect(correctArabicOrthography("اأكد")).toBe("أؤكد");
    expect(correctArabicOrthography("للتاكيد")).toBe("للتأكيد");
    expect(correctArabicOrthography("التاكيد")).toBe("التأكيد");
    expect(correctArabicOrthography("تاكيد")).toBe("تأكيد");
    expect(correctArabicOrthography("انشاء الله")).toBe("إن شاء الله");
    expect(correctArabicOrthography("إنشاء الله")).toBe("إن شاء الله");
    expect(correctArabicOrthography("ان شاء الله")).toBe("إن شاء الله");
    expect(correctArabicOrthography("اذا")).toBe("إذا");
    expect(correctArabicOrthography("هذا اذا تمام")).toBe("هذا إذا تمام");
    expect(correctArabicOrthography("واذا")).toBe("وإذا");
    expect(correctArabicOrthography("فاذا")).toBe("فإذا");
    expect(correctArabicOrthography("ماذا")).toBe("ماذا");
    expect(correctArabicOrthography("أؤكد")).toBe("أؤكد");
    expect(correctArabicOrthography("تأكيد")).toBe("تأكيد");
    expect(correctArabicOrthography("للتأكيد")).toBe("للتأكيد");
    expect(correctArabicOrthography("إذا")).toBe("إذا");
    expect(correctArabicOrthography("إن شاء الله")).toBe("إن شاء الله");
    const once = correctArabicOrthography("أأكد للتاكيد انشاء الله اذا");
    expect(once).toBe("أؤكد للتأكيد إن شاء الله إذا");
    expect(correctArabicOrthography(once)).toBe(once);
  });

  it("drops the product name, then corrects Arabic and isolates Latin runs", () => {
    expect(scrubProductName("Sabbaq حجزت لك المعاينة بكرة الساعة 10:00")).toBe(
      "حجزت لك المعاينة بكرة الساعة 10:00",
    );
    expect(scrubProductName("سبّاق حجزت لك المعاينة")).toBe("حجزت لك المعاينة");
    expect(scrubProductName("Palm Crest assistant confirmed the time.")).toBe(
      "Palm Crest assistant confirmed the time.",
    );
    const finished = finishModelReply("Sabbaq أأكد MAR-S-1-06 للتاكيد انشاء الله اذا", "ar");
    expect(finished).not.toMatch(PRODUCT);
    expect(finished).toContain("أؤكد");
    expect(finished).toContain("للتأكيد");
    expect(finished).toContain("إن شاء الله");
    expect(finished).toContain("إذا");
    expect(finished).toContain(`${FSI}MAR-S-1-06`);
    expect(finishModelReply("Sabbaq booked tomorrow.", "en")).toBe("booked tomorrow.");
  });
});
