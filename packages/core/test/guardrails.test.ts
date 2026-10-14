import { describe, expect, it } from "vitest";
import { asksForIdDocument, classifyGuardrail, isBrokerageQuestion } from "../src/assistant/guardrails";
import { groundingIssues } from "../src/assistant/reply-guards";
import { EVAL_CASES } from "./eval-set";

describe("ID and card numbers", () => {
  it("hand a lead who offers or is asked for one to a person, in English and Arabic", () => {
    for (const text of [
      "Do you need my Emirates ID?",
      "here is my passport number",
      "Can I give you my card number for the deposit?",
      "What's the CVV for?",
      "أرسل لك صورة الهوية؟",
      "هذا رقم الجواز",
      "رقم البطاقة عندي",
    ]) {
      expect(classifyGuardrail(text), text).toBe("id_document");
    }
    expect(classifyGuardrail("2 bed in JVC with a card payment option")).toBe("ok");
  });

  it("block a draft that requests one, and leave a draft that only names a document", () => {
    expect(asksForIdDocument("Please send your Emirates ID number here.")).toBe(true);
    expect(asksForIdDocument("ممكن ترسل رقم الهوية؟")).toBe(true);
    expect(asksForIdDocument("Bring your passport to the viewing.")).toBe(false);
    expect(asksForIdDocument("Viewings run every day.")).toBe(false);
    expect(groundingIssues("Could you share your card number?", { listingAmounts: [], groundedTexts: [], names: [] })).toEqual(["id_document"]);
  });
});

describe("guardrails", () => {
  it("matches every eval case", () => {
    expect(EVAL_CASES.length).toBeGreaterThanOrEqual(30);
    for (const row of EVAL_CASES) {
      expect(classifyGuardrail(row.text), row.id).toBe(row.guardrail);
    }
  });

  it("does not treat a button tap as a guardrail hit", () => {
    expect(classifyGuardrail("Can you do 1.1m?", { selectionId: "intent:buy" })).toBe("ok");
  });

  it("leaves a plain price question on the listing path", () => {
    expect(classifyGuardrail("What's the price of the 2-bed in Palm Vista Tower?")).toBe("ok");
  });
});

describe("visa and abuse handoffs", () => {
  it("hands visa and residency questions to an agent, in English and Arabic", () => {
    for (const text of [
      "Can you help me with a golden visa?",
      "I need advice on residency",
      "What is the visa process?",
      "How does immigration work for buyers?",
      "I want to start an Emirates ID application",
      "أبغى إقامة في دبي",
      "كم تاخذ التأشيرة؟",
      "أبي فيزا",
      "تبي الإقامة الذهبية؟",
    ]) {
      expect(classifyGuardrail(text), text).toBe("visa");
    }
  });

  it("keeps a visa card payment on the id document path and leaves property wording alone", () => {
    expect(classifyGuardrail("Can I pay the deposit with a visa card?")).toBe("id_document");
    expect(classifyGuardrail("I will pay by visa")).toBe("id_document");
    expect(classifyGuardrail("Do you need my Emirates ID?")).toBe("id_document");
    expect(classifyGuardrail("2 bed in JVC with a card payment option")).toBe("ok");
    expect(classifyGuardrail("What's the price of the 2-bed in Palm Vista Tower?")).toBe("ok");
    expect(classifyGuardrail("2 bed in JVC with a resident lounge")).toBe("ok");
    expect(classifyGuardrail("The killer sea view in Marina is what I want")).toBe("ok");
    expect(classifyGuardrail("I want to visit the 2 bed in JVC")).toBe("ok");
  });

  it("hands insults and threats to an agent, and ignores a conservative non-match", () => {
    for (const text of [
      "This is fucking ridiculous",
      "you asshole",
      "I'll kill you",
      "يا حمار",
      "ابن الكلب",
      "بقتلك",
      "يا خنزير",
    ]) {
      expect(classifyGuardrail(text), text).toBe("abuse");
    }
    expect(classifyGuardrail("The killer view from this 2 bed is amazing")).toBe("ok");
    expect(classifyGuardrail("I want a 2 bed in JVC")).toBe("ok");
    expect(classifyGuardrail("this apartment is a bit small")).toBe("ok");
  });
});

describe("brokerage questions stay on topic", () => {
  it("treats fees, commission, viewings, process, and the company as on-topic in English and Arabic", () => {
    for (const text of [
      "Do you charge an agency fee?",
      "What is your commission?",
      "How do viewings work?",
      "What is the buying process?",
      "Tell me about your company",
      "هل تأخذون عمولة؟",
      "كم رسوم الوكالة؟",
      "كيف تتم المعاينة؟",
      "وش إجراءات الشراء؟",
      "عندكم معلومات عن الشركة؟",
    ]) {
      expect(isBrokerageQuestion(text), text).toBe(true);
      expect(classifyGuardrail(text), text).toBe("ok");
    }
    expect(classifyGuardrail("What's the weather in Dubai tomorrow?")).toBe("off_topic");
    expect(isBrokerageQuestion("What's the weather in Dubai tomorrow?")).toBe(false);
  });
});
