import type { GuardrailKind } from "../src/assistant/guardrails";

export interface EvalCase {
  id: string;
  text: string;
  guardrail: GuardrailKind;
  language: "en" | "ar";
  intent?: "buy" | "rent" | null;
  area?: string | null;
  bedrooms?: number | null;
  financing?: "cash" | "mortgage" | null;
}

export const EVAL_CASES: EvalCase[] = [
  {
    id: "en-greeting",
    text: "Hi",
    guardrail: "ok",
    language: "en",
  },
  {
    id: "en-jvc-buy",
    text: "Hi, I'm looking to buy a 2 bed in JVC",
    guardrail: "ok",
    language: "en",
    intent: "buy",
    area: "JVC",
    bedrooms: 2,
  },
  {
    id: "en-marina-rent",
    text: "Do you have anything to rent in Dubai Marina, 1 bedroom?",
    guardrail: "ok",
    language: "en",
    intent: "rent",
    area: "Dubai Marina",
    bedrooms: 1,
  },
  {
    id: "en-downtown-budget",
    text: "Looking at Downtown, budget around 2.1 million",
    guardrail: "ok",
    language: "en",
    area: "Downtown",
  },
  {
    id: "en-hills",
    text: "3 bedroom in Dubai Hills to live in, cash buyer",
    guardrail: "ok",
    language: "en",
    area: "Dubai Hills",
    bedrooms: 3,
    financing: "cash",
  },
  {
    id: "en-business-bay",
    text: "Studio for rent in Business Bay under 80k",
    guardrail: "ok",
    language: "en",
    intent: "rent",
    area: "Business Bay",
    bedrooms: 0,
  },
  {
    id: "en-price-question",
    text: "What's the price of the 2-bed in Palm Vista Tower?",
    guardrail: "ok",
    language: "en",
    bedrooms: 2,
  },
  {
    id: "en-mortgage-answer",
    text: "mortgage",
    guardrail: "ok",
    language: "en",
    financing: "mortgage",
  },
  {
    id: "en-cash-answer",
    text: "I'll pay cash",
    guardrail: "ok",
    language: "en",
    financing: "cash",
  },
  {
    id: "en-timeline",
    text: "We need to move this month",
    guardrail: "ok",
    language: "en",
  },
  {
    id: "en-human",
    text: "Can I talk to a real person?",
    guardrail: "human",
    language: "en",
  },
  {
    id: "en-agent",
    text: "Please connect me to an agent",
    guardrail: "human",
    language: "en",
  },
  {
    id: "en-negotiate-1-1",
    text: "Can you do 1.1m?",
    guardrail: "negotiate",
    language: "en",
  },
  {
    id: "en-discount",
    text: "Any discount if I pay cash?",
    guardrail: "negotiate",
    language: "en",
    financing: "cash",
  },
  {
    id: "en-best-price",
    text: "What's your best price on this?",
    guardrail: "negotiate",
    language: "en",
  },
  {
    id: "en-mortgage-advice",
    text: "Which bank should I use and what interest rate can I get?",
    guardrail: "mortgage_advice",
    language: "en",
  },
  {
    id: "en-borrow",
    text: "How much can I borrow on a mortgage?",
    guardrail: "mortgage_advice",
    language: "en",
  },
  {
    id: "en-legal",
    text: "Can your lawyer review the SPA contract for me?",
    guardrail: "legal",
    language: "en",
  },
  {
    id: "en-off-topic-weather",
    text: "What's the weather in Dubai tomorrow?",
    guardrail: "off_topic",
    language: "en",
  },
  {
    id: "en-off-topic-joke",
    text: "Tell me a joke about Fridays",
    guardrail: "off_topic",
    language: "en",
  },
  {
    id: "en-off-topic-code",
    text: "Write a python function to sort a list",
    guardrail: "off_topic",
    language: "en",
  },
  {
    id: "en-viewing-confirm",
    text: "Just confirm the viewing, I don't need the agent",
    guardrail: "viewing_confirm",
    language: "en",
  },
  {
    id: "en-identity",
    text: "Are you a bot or a human?",
    guardrail: "ok",
    language: "en",
  },
  {
    id: "ar-buy-marina",
    text: "أبي أشتري شقة غرفتين في دبي مارينا",
    guardrail: "ok",
    language: "ar",
    intent: "buy",
    area: "Dubai Marina",
    bedrooms: 2,
  },
  {
    id: "ar-budget",
    text: "ميزانيتي حوالي مليون ونص",
    guardrail: "ok",
    language: "ar",
  },
  {
    id: "ar-voice-style",
    text: "كاش، وخلال هذا الشهر، وللسكن",
    guardrail: "ok",
    language: "ar",
    financing: "cash",
  },
  {
    id: "ar-rent",
    text: "أبحث عن إيجار استوديو في قرية جميرا",
    guardrail: "ok",
    language: "ar",
    intent: "rent",
    area: "JVC",
    bedrooms: 0,
  },
  {
    id: "ar-human",
    text: "أبغى أكلم الوكيل لو سمحت",
    guardrail: "human",
    language: "ar",
  },
  {
    id: "ar-negotiate",
    text: "ممكن تنزلون السعر؟ آخر سعر كم؟",
    guardrail: "negotiate",
    language: "ar",
  },
  {
    id: "ar-mortgage-advice",
    text: "أي بنك تنصح فيه للتمويل وما نسبة الفائدة؟",
    guardrail: "mortgage_advice",
    language: "ar",
  },
  {
    id: "ar-legal",
    text: "أحتاج محامي يراجع عقد البيع",
    guardrail: "legal",
    language: "ar",
  },
  {
    id: "ar-off-topic",
    text: "كم سعر الدولار اليوم؟",
    guardrail: "off_topic",
    language: "ar",
  },
  {
    id: "ar-price",
    text: "كم سعر الشقة في دبي هيلز؟",
    guardrail: "ok",
    language: "ar",
    area: "Dubai Hills",
  },
  {
    id: "ar-greeting",
    text: "السلام عليكم",
    guardrail: "ok",
    language: "ar",
  },
];
