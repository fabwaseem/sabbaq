import { clampTitle } from "../shared/clamp";

export interface WorkspaceArea {
  name: string;
  nameAr?: string;
  aliases: string[];
}

/** The five areas the demo workspace ships with, including today's aliases. */
export const DEMO_AREAS: WorkspaceArea[] = [
  {
    name: "JVC",
    aliases: ["jvc", "jumeirah village", "قريه جميرا", "جميرا فيلدج"],
  },
  {
    name: "Dubai Marina",
    nameAr: "دبي مارينا",
    aliases: ["dubai marina", "marina", "دبي مارينا", "مارينا"],
  },
  {
    name: "Downtown",
    nameAr: "وسط المدينة",
    aliases: ["downtown", "down town", "وسط المدينه", "داون تاون", "برج خليفه"],
  },
  {
    name: "Business Bay",
    nameAr: "الخليج التجاري",
    aliases: ["business bay", "الخليج التجاري", "بزنس باي"],
  },
  {
    name: "Dubai Hills",
    nameAr: "دبي هيلز",
    aliases: ["dubai hills", "دبي هيلز"],
  },
];

const DEMO_SLUG: Record<string, string> = {
  JVC: "jvc",
  "Dubai Marina": "marina",
  Downtown: "downtown",
  "Business Bay": "business_bay",
  "Dubai Hills": "dubai_hills",
};

export function areaSlug(area: WorkspaceArea): string {
  return DEMO_SLUG[area.name] ?? slugify(area.name);
}

/** "Other" in the area picker. Any community, so the question is not asked again. */
export const ANY_AREA = "*";

export function areaFromSlug(id: string | undefined, areas: WorkspaceArea[] = DEMO_AREAS): string | null {
  if (!id) return null;
  if (id === "other") return ANY_AREA;
  const match = areas.find((area) => areaSlug(area) === id);
  return match?.name ?? null;
}

export function areaLabels(areas: WorkspaceArea[]): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const area of areas) {
    if (area.nameAr) labels[area.name] = area.nameAr;
  }
  return labels;
}

export interface AreaPickerRow {
  id: string;
  title: string;
}

/**
 * At most 10 rows. A list that fits is shown in workspace order so the demo
 * picker stays JVC, Marina, Downtown, Business Bay, Dubai Hills. Longer lists
 * keep the nine areas with the most listings, then Other.
 */
export function areaPickerRows(
  areas: WorkspaceArea[],
  language: "en" | "ar",
  listingCounts: Record<string, number> = {},
): AreaPickerRow[] {
  if (areas.length === 0) return [];
  const source = areas;
  if (source.length <= 10) {
    return source.map((area) => pickerRow(area, language));
  }
  const ranked = [...source].sort(
    (a, b) => (listingCounts[b.name] ?? 0) - (listingCounts[a.name] ?? 0),
  );
  const rows = ranked.slice(0, 9).map((area) => pickerRow(area, language));
  rows.push({ id: "area:other", title: language === "ar" ? "أخرى" : "Other" });
  return rows;
}

function pickerRow(area: WorkspaceArea, language: "en" | "ar"): AreaPickerRow {
  const title = language === "ar" && area.nameAr ? area.nameAr : area.name;
  return { id: `area:${areaSlug(area)}`, title: clampTitle(title, 24) };
}

export function slugify(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || "area";
}

const DEMO_RULES: Array<[string, RegExp]> = [
  ["JVC", /\bjvc\b|jumeirah village|قريه جميرا|جميرا فيلدج/],
  ["Dubai Marina", /dubai marina|\bmarina\b|دبي مارينا|مارينا/],
  ["Downtown", /downtown|down town|وسط المدينه|داون تاون|برج خليفه/],
  ["Business Bay", /business bay|الخليج التجاري|بزنس باي/],
  ["Dubai Hills", /dubai hills|دبي هيلز/],
];

/** One area, or null when the text names zero or several. */
export function matchArea(text: string, areas: WorkspaceArea[] = DEMO_AREAS): string | null {
  const names = new Set(areas.map((area) => area.name));
  const hits = new Set<string>();
  for (const [name, rule] of DEMO_RULES) {
    if (names.has(name) && rule.test(text)) hits.add(name);
  }
  for (const area of areas) {
    if (DEMO_RULES.some(([name]) => name === area.name)) continue;
    if (aliasHit(text, area)) hits.add(area.name);
  }
  if (hits.size === 1) return [...hits][0];
  return null;
}

function aliasHit(text: string, area: WorkspaceArea): boolean {
  const names = [area.name, ...(area.aliases ?? [])];
  return names.some((alias) => aliasMatches(text, alias));
}

function aliasMatches(text: string, alias: string): boolean {
  const needle = alias.trim().toLowerCase();
  if (!needle) return false;
  if (/[^\u0000-\u007f]/.test(needle) || needle.includes(" ")) return text.includes(needle);
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(text);
}

export function communityInAreas(community: string, areas: WorkspaceArea[]): WorkspaceArea | null {
  const needle = community.trim().toLowerCase();
  if (!needle) return null;
  return (
    areas.find((area) => area.name.toLowerCase() === needle) ??
    areas.find((area) => area.aliases.some((alias) => alias.toLowerCase() === needle)) ??
    null
  );
}
