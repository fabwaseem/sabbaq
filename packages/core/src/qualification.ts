import type { Qualification, QuestionId } from "./types";

/**
 * Buyers are asked cash or mortgage, then live or invest. Renters are asked
 * live or invest instead of a mortgage. A field the lead already answered is
 * skipped, so a buyer who already said "to live in" is not asked again.
 */
export function nextQuestion(q: Qualification): QuestionId | null {
  if (!q.intent) return "intent";
  if (q.budgetMinAed == null && q.budgetMaxAed == null) return "budget";
  if (!q.area) return "area";
  if (q.bedrooms == null) return "bedrooms";
  if (!q.timeline) return "timeline";
  if (q.intent === "buy" && !q.financing) return "financing";
  if (!q.purpose) return "purpose";
  return null;
}

export function isQualified(q: Qualification): boolean {
  return nextQuestion(q) == null;
}

export function missingFields(q: Qualification): QuestionId[] {
  const fields: QuestionId[] = [];
  let cursor: Qualification = { ...q };
  for (let i = 0; i < 8; i++) {
    const next = nextQuestion(cursor);
    if (!next) break;
    fields.push(next);
    cursor = fillPlaceholder(cursor, next);
  }
  return fields;
}

function fillPlaceholder(q: Qualification, id: QuestionId): Qualification {
  const next = { ...q };
  if (id === "intent") next.intent = "buy";
  if (id === "budget") next.budgetMaxAed = 1;
  if (id === "area") next.area = "JVC";
  if (id === "bedrooms") next.bedrooms = 1;
  if (id === "timeline") next.timeline = "browsing";
  if (id === "financing") next.financing = "cash";
  if (id === "purpose") next.purpose = "live";
  return next;
}

export function applyPatch(
  current: Qualification,
  patch: Partial<Qualification>,
  locked: Array<keyof Qualification> = [],
): Qualification {
  const next = { ...current };
  (Object.keys(patch) as Array<keyof Qualification>).forEach((key) => {
    const value = patch[key];
    if (value == null) return;
    if (locked.includes(key)) return;
    if (next[key] == null) {
      Object.assign(next, { [key]: value });
    }
  });
  return next;
}

export function applySelection(
  current: Qualification,
  selectionId: string,
): { qualification: Qualification; locked: Array<keyof Qualification> } {
  const qualification = { ...current };
  const locked: Array<keyof Qualification> = [];
  const [kind, value] = selectionId.split(":");
  if (kind === "intent" && (value === "buy" || value === "rent")) {
    qualification.intent = value;
    locked.push("intent");
  }
  if (kind === "budget") {
    const range = budgetFromId(value, qualification.intent);
    if (range) {
      qualification.budgetMinAed = range.min;
      qualification.budgetMaxAed = range.max;
      locked.push("budgetMinAed", "budgetMaxAed");
    }
  }
  if (kind === "area") {
    const area = areaFromId(value);
    if (area) {
      qualification.area = area;
      locked.push("area");
    }
  }
  if (kind === "beds") {
    const beds = Number(value);
    if (!Number.isNaN(beds)) {
      qualification.bedrooms = beds;
      locked.push("bedrooms");
    }
  }
  if (kind === "timeline") {
    const timeline = timelineFromId(value);
    if (timeline) {
      qualification.timeline = timeline;
      locked.push("timeline");
    }
  }
  if (kind === "finance" && (value === "cash" || value === "mortgage")) {
    qualification.financing = value;
    locked.push("financing");
  }
  if (kind === "purpose" && (value === "live" || value === "invest")) {
    qualification.purpose = value;
    locked.push("purpose");
  }
  return { qualification, locked };
}

interface BudgetBand {
  id: string;
  min: number;
  max: number | null;
}

const SALE_BANDS: BudgetBand[] = [
  { id: "under_1m", min: 0, max: 1_000_000 },
  { id: "1_2m", min: 1_000_000, max: 2_000_000 },
  { id: "2_4m", min: 2_000_000, max: 4_000_000 },
  { id: "4m_plus", min: 4_000_000, max: null },
];

const RENT_BANDS: BudgetBand[] = [
  { id: "under_80k", min: 0, max: 80_000 },
  { id: "80_120", min: 80_000, max: 120_000 },
  { id: "120_180", min: 120_000, max: 180_000 },
  { id: "180_plus", min: 180_000, max: null },
];

export function budgetFromId(
  id: string | undefined,
  intent: Qualification["intent"],
): { min: number; max: number | null } | null {
  const table = intent === "rent" ? RENT_BANDS : SALE_BANDS;
  const band = table.find((item) => item.id === id);
  if (!band) return null;
  return { min: band.min, max: band.max };
}

/**
 * A typed amount is stored around that amount. Tap-button bands stay on
 * `budgetFromId` and are not passed through here.
 * about/around/حوالي/تقريبا → X±10%. A plain rent budget, or "my budget is X"
 * per year (بالسنة), is also X±10%. A bare amount or "up to X" → max X, min ~0.8X.
 */
export function spokenPointBudget(
  amount: number,
  mode: "point" | "under" | "around",
): { min: number; max: number } {
  const value = Math.round(amount);
  if (mode === "around") {
    return { min: Math.round(value * 0.9), max: Math.round(value * 1.1) };
  }
  return { min: Math.round(value * 0.8), max: value };
}

/** A typed range keeps the ends the lead said. */
export function spokenRangeBudget(low: number, high: number): { min: number; max: number } {
  return { min: Math.round(Math.min(low, high)), max: Math.round(Math.max(low, high)) };
}

export function areaFromId(id: string | undefined) {
  switch (id) {
    case "jvc":
      return "JVC" as const;
    case "marina":
      return "Dubai Marina" as const;
    case "downtown":
      return "Downtown" as const;
    case "business_bay":
      return "Business Bay" as const;
    case "dubai_hills":
      return "Dubai Hills" as const;
    default:
      return null;
  }
}

export function timelineFromId(id: string | undefined) {
  switch (id) {
    case "month":
      return "this_month" as const;
    case "1_3":
      return "1_3_months" as const;
    case "3_6":
      return "3_6_months" as const;
    case "browsing":
      return "browsing" as const;
    default:
      return null;
  }
}
