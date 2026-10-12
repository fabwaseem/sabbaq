import { areaFromSlug, DEMO_AREAS, type WorkspaceArea } from "./areas";
import type { Qualification, QuestionId } from "../shared/types";

/**
 * Buyers are asked cash or mortgage, then live or invest. Renters are asked
 * live or invest instead of a mortgage. A field the lead already answered is
 * skipped, so a buyer who already said "to live in" is not asked again.
 */
export type StepId = QuestionId;

export interface QuestionStep {
  id: StepId;
  enabled: boolean;
}

/** Today's order. The UAE step stays off until a workspace turns it on. */
export const DEFAULT_QUESTION_STEPS: QuestionStep[] = [
  { id: "intent", enabled: true },
  { id: "budget", enabled: true },
  { id: "area", enabled: true },
  { id: "bedrooms", enabled: true },
  { id: "timeline", enabled: true },
  { id: "financing", enabled: true },
  { id: "purpose", enabled: true },
  { id: "uae", enabled: false },
];

const STEP_IDS = new Set<StepId>(DEFAULT_QUESTION_STEPS.map((step) => step.id));

export function normalizeQuestionSteps(steps: QuestionStep[] | null | undefined): QuestionStep[] | null {
  if (!steps || steps.length === 0) return null;
  const used = new Set<StepId>();
  const ordered: QuestionStep[] = [];
  for (const step of steps) {
    if (!STEP_IDS.has(step.id) || used.has(step.id)) continue;
    ordered.push({ id: step.id, enabled: step.enabled !== false });
    used.add(step.id);
  }
  for (const step of DEFAULT_QUESTION_STEPS) {
    if (!used.has(step.id)) ordered.push({ id: step.id, enabled: false });
  }
  return ordered;
}

export function nextQuestion(q: Qualification, steps?: QuestionStep[] | null): QuestionId | null {
  const order = normalizeQuestionSteps(steps);
  if (!order) return defaultNextQuestion(q);
  for (const step of order) {
    if (!step.enabled) continue;
    if (step.id === "financing" && q.intent !== "buy") continue;
    if (stepUnanswered(q, step.id)) return step.id;
  }
  return null;
}

function defaultNextQuestion(q: Qualification): QuestionId | null {
  if (!q.intent) return "intent";
  if (q.budgetMinAed == null && q.budgetMaxAed == null) return "budget";
  if (!q.area) return "area";
  if (q.bedrooms == null) return "bedrooms";
  if (!q.timeline) return "timeline";
  if (q.intent === "buy" && !q.financing) return "financing";
  if (!q.purpose) return "purpose";
  return null;
}

function stepUnanswered(q: Qualification, id: QuestionId): boolean {
  if (id === "intent") return !q.intent;
  if (id === "budget") return q.budgetMinAed == null && q.budgetMaxAed == null;
  if (id === "area") return !q.area;
  if (id === "bedrooms") return q.bedrooms == null;
  if (id === "timeline") return !q.timeline;
  if (id === "financing") return !q.financing;
  if (id === "purpose") return !q.purpose;
  return q.inUae == null;
}

export function isQualified(q: Qualification, steps?: QuestionStep[] | null): boolean {
  return nextQuestion(q, steps) == null;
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
  if (id === "uae") next.inUae = true;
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
  areas: WorkspaceArea[] = DEMO_AREAS,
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
    const area = areaFromId(value, areas);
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
  if (kind === "uae" && (value === "yes" || value === "no")) {
    qualification.inUae = value === "yes";
    locked.push("inUae");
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

export function areaFromId(id: string | undefined, areas: WorkspaceArea[] = DEMO_AREAS) {
  return areaFromSlug(id, areas);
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
