import type { Qualification, QuestionId } from "./types";

/**
 * At most six questions. Buyers are asked cash/mortgage; renters are asked
 * live/invest. Purpose on a purchase is captured if the lead says it, and is
 * not a seventh question.
 */
export function nextQuestion(q: Qualification): QuestionId | null {
  if (!q.intent) return "intent";
  if (q.budgetMinAed == null && q.budgetMaxAed == null) return "budget";
  if (!q.area) return "area";
  if (q.bedrooms == null) return "bedrooms";
  if (!q.timeline) return "timeline";
  if (q.intent === "buy" && !q.financing) return "financing";
  if (q.intent === "rent" && !q.purpose) return "purpose";
  return null;
}

export function isQualified(q: Qualification): boolean {
  return nextQuestion(q) == null;
}

export function missingFields(q: Qualification): QuestionId[] {
  const fields: QuestionId[] = [];
  let cursor: Qualification = { ...q };
  for (let i = 0; i < 6; i++) {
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

export function budgetFromId(
  id: string | undefined,
  intent: Qualification["intent"],
): { min: number; max: number | null } | null {
  const sale: Record<string, { min: number; max: number | null }> = {
    under_1m: { min: 0, max: 1_000_000 },
    "1_2m": { min: 1_000_000, max: 2_000_000 },
    "2_4m": { min: 2_000_000, max: 4_000_000 },
    "4m_plus": { min: 4_000_000, max: null },
  };
  const rent: Record<string, { min: number; max: number | null }> = {
    under_80k: { min: 0, max: 80_000 },
    "80_120": { min: 80_000, max: 120_000 },
    "120_180": { min: 120_000, max: 180_000 },
    "180_plus": { min: 180_000, max: null },
  };
  const table = intent === "rent" ? rent : sale;
  if (!id || !table[id]) return null;
  return table[id];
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
