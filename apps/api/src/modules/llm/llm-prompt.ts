import { personaPromptLines, type AgentGender, type Qualification, type Tone } from "@sabbaq/core";

export interface PersonaPrompt {
  tone: Tone | null;
  doNotSay: string[];
}

export const REPLY_MAX_TOKENS = 300;
export const EXTRACT_MAX_TOKENS = 160;

export function extractPrompt(text: string): string {
  return [
    "Extract only facts the lead stated. null if unsaid. Do not guess.",
    "Budget AED: about/around/حوالي/تقريبا, or a rent or yearly \"my budget is X\", → min=round(0.9*X) max=round(1.1*X). Else max=X min=round(0.8*X). A range keeps both ends.",
    text,
  ].join("\n");
}

export function replyPrompt(text: string, language: "en" | "ar", gender: AgentGender | null, persona: PersonaPrompt | null = null): string {
  const lines = [
    language === "ar"
      ? "Rewrite in short polite Gulf Arabic. Return only the message."
      : "Rewrite in short clear English. Return only the message.",
    "Keep every number, listing reference, price, and name unchanged.",
    "Keep every person and brokerage name exactly as written. Do not translate or transliterate names.",
    "Do not add listings, discounts, legal advice, or mortgage advice.",
    "Do not say a viewing is confirmed unless the source says it is confirmed.",
    "Do not name any software product. Speak only as this brokerage's assistant.",
  ];
  if (language === "ar") {
    lines.push("Use correct Arabic orthography, including hamzas.");
    if (gender === "female") {
      lines.push("The agent is female. Use هي and وكيلة مرخّصة. Do not call her هو or وكيل مرخّص.");
    } else if (gender === "male") {
      lines.push("The agent is male. Use هو and وكيل مرخّص.");
    } else {
      lines.push("Do not use هو or هي for the agent.");
    }
  }
  lines.push(...personaPromptLines(persona));
  lines.push(text);
  return lines.join("\n");
}

export const EXTRACTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    intent: { anyOf: [{ type: "string", enum: ["buy", "rent"] }, { type: "null" }] },
    budgetMinAed: { anyOf: [{ type: "number" }, { type: "null" }] },
    budgetMaxAed: { anyOf: [{ type: "number" }, { type: "null" }] },
    area: {
      anyOf: [
        { type: "string", enum: ["JVC", "Dubai Marina", "Downtown", "Business Bay", "Dubai Hills"] },
        { type: "null" },
      ],
    },
    bedrooms: { anyOf: [{ type: "number" }, { type: "null" }] },
    timeline: {
      anyOf: [
        { type: "string", enum: ["this_month", "1_3_months", "3_6_months", "browsing"] },
        { type: "null" },
      ],
    },
    financing: { anyOf: [{ type: "string", enum: ["cash", "mortgage"] }, { type: "null" }] },
    purpose: { anyOf: [{ type: "string", enum: ["live", "invest"] }, { type: "null" }] },
  },
  required: [
    "intent",
    "budgetMinAed",
    "budgetMaxAed",
    "area",
    "bedrooms",
    "timeline",
    "financing",
    "purpose",
  ],
} as const;

export function sanitizePatch(patch: Partial<Qualification>): Partial<Qualification> {
  const areas = ["JVC", "Dubai Marina", "Downtown", "Business Bay", "Dubai Hills"];
  const next: Partial<Qualification> = {};
  if (patch.intent === "buy" || patch.intent === "rent") next.intent = patch.intent;
  if (typeof patch.budgetMinAed === "number") next.budgetMinAed = patch.budgetMinAed;
  if (typeof patch.budgetMaxAed === "number") next.budgetMaxAed = patch.budgetMaxAed;
  if (typeof patch.area === "string" && areas.includes(patch.area)) next.area = patch.area as Qualification["area"];
  if (typeof patch.bedrooms === "number") next.bedrooms = patch.bedrooms;
  if (
    patch.timeline === "this_month" ||
    patch.timeline === "1_3_months" ||
    patch.timeline === "3_6_months" ||
    patch.timeline === "browsing"
  ) {
    next.timeline = patch.timeline;
  }
  if (patch.financing === "cash" || patch.financing === "mortgage") next.financing = patch.financing;
  if (patch.purpose === "live" || patch.purpose === "invest") next.purpose = patch.purpose;
  return next;
}
