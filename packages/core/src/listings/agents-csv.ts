import { communityInAreas, type WorkspaceArea } from "../leads/areas";

export interface AgentCsvRow {
  name: string;
  phone: string;
  languages: Array<"en" | "ar">;
  areas: string[];
  gender: "female" | "male" | null;
  active: boolean;
  brn: string | null;
  specialities: string[];
}

export const MAX_SPECIALITIES = 10;

/**
 * Free tags such as `off-plan`, `ready`, `rent`, `luxury`. Lowercased, de-duplicated, at most 10 of 2 to 30 characters.
 * Null when any tag has another shape, so the caller can name the field.
 */
export function parseSpecialities(value: unknown): string[] | null {
  const items = typeof value === "string" ? splitList(value) : Array.isArray(value) ? value : null;
  if (!items) return null;
  const tags: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") return null;
    const tag = item.trim().toLowerCase().replace(/\s+/g, "-");
    if (!tag) continue;
    if (!/^[\p{L}\p{N}][\p{L}\p{N}-]{1,29}$/u.test(tag)) return null;
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags.length > MAX_SPECIALITIES ? null : tags;
}

/** Stable codes so the app can show CSV problems in Arabic. `message` stays English for the API and logs. */
export type CsvErrorCode =
  | "no_header"
  | "missing_column"
  | "repeated"
  | "required"
  | "invalid_phone"
  | "invalid_languages"
  | "unknown_area"
  | "invalid_gender"
  | "invalid_active"
  | "invalid_specialities"
  | "permit_missing"
  | "permit_expired"
  | "invalid_purpose"
  | "invalid_furnishing"
  | "permit_too_long"
  | "invalid_date"
  | "whole_number"
  | "positive_number";

export interface AgentCsvError {
  row: number;
  field: string;
  message: string;
  code: CsvErrorCode;
  /** The offending value or limit the code refers to, when there is one. */
  value?: string;
}

export interface AgentImportPlan {
  valid: boolean;
  errors: AgentCsvError[];
  rows: AgentCsvRow[];
  toCreate: string[];
  toUpdate: string[];
}

const E164 = /^\+[1-9]\d{7,14}$/;

export function planAgentImport(
  csv: string,
  areas: WorkspaceArea[],
  existingPhones: string[],
  phoneOk: (phone: string) => boolean = (phone) => E164.test(phone),
): AgentImportPlan {
  const table = parseTable(csv);
  const errors: AgentCsvError[] = [];
  if (table.length === 0) {
    return {
      valid: false,
      errors: [{ row: 1, field: "header", code: "no_header", message: "The file has no header row" }],
      rows: [],
      toCreate: [],
      toUpdate: [],
    };
  }
  const header = table[0].map((cell) => cell.trim().toLowerCase());
  const index = (name: string) => header.indexOf(name);
  const phoneColumn = index("phone") >= 0 ? "phone" : "whatsapp";
  const areaColumn = index("areas") >= 0 ? "areas" : "communities";
  for (const [column, field] of [
    ["name", "name"],
    [phoneColumn, "phone"],
    ["languages", "languages"],
    [areaColumn, "areas"],
  ] as const) {
    if (index(column) < 0) errors.push({ row: 1, field, code: "missing_column", value: field, message: `Missing ${field} column` });
  }
  const rows: AgentCsvRow[] = [];
  const seen = new Set<string>();
  if (errors.length === 0) {
    for (let i = 1; i < table.length; i += 1) {
      const cells = table[i];
      if (cells.every((cell) => !cell.trim())) continue;
      const row = i + 1;
      const column = (name: string) => (name === "phone" ? phoneColumn : name === "areas" ? areaColumn : name);
      const get = (name: string) => {
        const at = index(column(name));
        return at < 0 ? "" : (cells[at] ?? "").trim();
      };
      const parsed = parseAgentRow(get, row, areas, phoneOk, errors);
      if (!parsed) continue;
      if (seen.has(parsed.phone)) {
        errors.push({ row, field: "phone", code: "repeated", value: parsed.phone, message: `phone ${parsed.phone} is repeated in this file` });
      }
      seen.add(parsed.phone);
      rows.push(parsed);
    }
  }
  const known = new Set(existingPhones.map((phone) => phone.replace(/\s/g, "")));
  return {
    valid: errors.length === 0,
    errors,
    rows: errors.length === 0 ? rows : [],
    toCreate: rows.filter((row) => !known.has(row.phone)).map((row) => row.phone),
    toUpdate: rows.filter((row) => known.has(row.phone)).map((row) => row.phone),
  };
}

function parseAgentRow(
  get: (name: string) => string,
  row: number,
  areas: WorkspaceArea[],
  phoneOk: (phone: string) => boolean,
  errors: AgentCsvError[],
): AgentCsvRow | null {
  const before = errors.length;
  const name = get("name");
  if (!name) errors.push({ row, field: "name", code: "required", message: "name is required" });
  const phone = get("phone").replace(/\s/g, "");
  if (!phoneOk(phone)) errors.push({ row, field: "phone", code: "invalid_phone", message: "phone must be E.164, like +971500000000" });
  const languages = splitList(get("languages"))
    .map((item) => item.toLowerCase())
    .filter((item): item is "en" | "ar" => item === "en" || item === "ar");
  if (languages.length === 0) errors.push({ row, field: "languages", code: "invalid_languages", message: "languages must include en or ar" });
  const areaNames = splitList(get("areas"));
  const resolved: string[] = [];
  for (const areaName of areaNames) {
    const match = communityInAreas(areaName, areas);
    if (!match) {
      errors.push({ row, field: "areas", code: "unknown_area", value: areaName, message: `unknown area ${areaName} — add it to areas or fix the row` });
    }
    else if (!resolved.includes(match.name)) resolved.push(match.name);
  }
  const genderRaw = get("gender").toLowerCase();
  const gender = genderRaw === "female" || genderRaw === "male" ? genderRaw : null;
  if (genderRaw && !gender) errors.push({ row, field: "gender", code: "invalid_gender", message: "gender must be female or male" });
  const activeRaw = get("active").toLowerCase();
  const inactive = activeRaw === "false" || activeRaw === "no" || activeRaw === "0";
  const activeKnown = activeRaw === "" || inactive || activeRaw === "true" || activeRaw === "yes" || activeRaw === "1";
  if (!activeKnown) errors.push({ row, field: "active", code: "invalid_active", message: "active must be true or false" });
  const brn = get("brn") || null;
  const specialities = parseSpecialities(get("specialities") || get("specialties"));
  if (!specialities) {
    errors.push({
      row,
      field: "specialities",
      code: "invalid_specialities",
      value: String(MAX_SPECIALITIES),
      message: `specialities must be up to ${MAX_SPECIALITIES} short tags, like off-plan|luxury`,
    });
  }
  if (errors.length > before || !name || !phoneOk(phone) || languages.length === 0 || !specialities) return null;
  return { name, phone, languages, areas: resolved, gender, active: !inactive, brn, specialities };
}

function splitList(value: string): string[] {
  return value
    .split(/[|,;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseTable(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const char = src[i];
    if (quoted) {
      if (char === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && src[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += char;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
