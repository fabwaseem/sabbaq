import { communityInAreas, type WorkspaceArea } from "./areas";

export interface AgentCsvRow {
  name: string;
  phone: string;
  languages: Array<"en" | "ar">;
  areas: string[];
  gender: "female" | "male" | null;
}

export interface AgentCsvError {
  row: number;
  field: string;
  message: string;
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
    return { valid: false, errors: [{ row: 1, field: "header", message: "The file has no header row" }], rows: [], toCreate: [], toUpdate: [] };
  }
  const header = table[0].map((cell) => cell.trim().toLowerCase());
  const index = (name: string) => header.indexOf(name);
  for (const required of ["name", "phone", "languages", "areas"]) {
    if (index(required) < 0) errors.push({ row: 1, field: required, message: `Missing ${required} column` });
  }
  const rows: AgentCsvRow[] = [];
  const seen = new Set<string>();
  if (errors.length === 0) {
    for (let i = 1; i < table.length; i += 1) {
      const cells = table[i];
      if (cells.every((cell) => !cell.trim())) continue;
      const row = i + 1;
      const get = (name: string) => (cells[index(name)] ?? "").trim();
      const parsed = parseAgentRow(get, row, areas, phoneOk, errors);
      if (!parsed) continue;
      if (seen.has(parsed.phone)) errors.push({ row, field: "phone", message: `phone ${parsed.phone} is repeated in this file` });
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
  if (!name) errors.push({ row, field: "name", message: "name is required" });
  const phone = get("phone").replace(/\s/g, "");
  if (!phoneOk(phone)) errors.push({ row, field: "phone", message: "phone must be E.164, like +971500000000" });
  const languages = get("languages")
    .split(/[|,]/)
    .map((item) => item.trim().toLowerCase())
    .filter((item): item is "en" | "ar" => item === "en" || item === "ar");
  if (languages.length === 0) errors.push({ row, field: "languages", message: "languages must include en or ar" });
  const areaNames = get("areas")
    .split(/[|,]/)
    .map((item) => item.trim())
    .filter(Boolean);
  const resolved: string[] = [];
  for (const areaName of areaNames) {
    const match = communityInAreas(areaName, areas);
    if (!match) errors.push({ row, field: "areas", message: `unknown area ${areaName} — add it to areas or fix the row` });
    else if (!resolved.includes(match.name)) resolved.push(match.name);
  }
  const genderRaw = get("gender").toLowerCase();
  const gender = genderRaw === "female" || genderRaw === "male" ? genderRaw : null;
  if (genderRaw && !gender) errors.push({ row, field: "gender", message: "gender must be female or male" });
  if (errors.length > before || !name || !phoneOk(phone) || languages.length === 0) return null;
  return { name, phone, languages, areas: resolved, gender };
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
