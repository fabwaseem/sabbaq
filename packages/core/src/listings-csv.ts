import { communityInAreas, type WorkspaceArea } from "./areas";

export interface ListingCsvRow {
  ref: string;
  title: string;
  community: string;
  building: string;
  purpose: "sale" | "rent";
  bedrooms: number;
  bathrooms: number;
  sizeSqft: number;
  priceAed: number;
  furnishing: "Furnished" | "Unfurnished" | "Semi-furnished";
  description: string;
  active: boolean;
}

export interface ListingCsvError {
  row: number;
  field: string;
  message: string;
}

export interface ExistingListingRef {
  ref: string;
  active: boolean;
}

export interface ListingImportPlan {
  valid: boolean;
  errors: ListingCsvError[];
  rows: ListingCsvRow[];
  toCreate: string[];
  toUpdate: string[];
  toDeactivate: string[];
}

export const LISTING_TEMPLATE_CSV = [
  "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active",
  "JVC-S-2-01,2BR apartment,JVC,Example Tower,sale,2,2,1180,1150000,Furnished,Mid-floor 2-bedroom with pool view.,true",
  "MAR-R-ST-02,Studio,Dubai Marina,Example Residences,rent,0,1,460,72000,Unfurnished,Annual rent. Studio near the tram.,true",
].join("\n");

const HEADER_ALIAS: Record<string, keyof ListingCsvRow | "sizeSqft" | "priceAed"> = {
  ref: "ref",
  title: "title",
  community: "community",
  building: "building",
  purpose: "purpose",
  bedrooms: "bedrooms",
  bathrooms: "bathrooms",
  sizesqft: "sizeSqft",
  size: "sizeSqft",
  priceaed: "priceAed",
  price: "priceAed",
  furnishing: "furnishing",
  description: "description",
  active: "active",
};

/** RFC-style CSV: quoted commas and newlines, doubled quotes, BOM, and CRLF. */
export function parseCsvTable(text: string): string[][] {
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
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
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

export function planListingImport(
  csv: string,
  areas: WorkspaceArea[],
  existing: ExistingListingRef[],
  strategy: "replace" | "upsert" = "replace",
): ListingImportPlan {
  const table = parseCsvTable(csv);
  const errors: ListingCsvError[] = [];
  if (table.length === 0) {
    return { valid: false, errors: [{ row: 1, field: "header", message: "The file has no header row" }], rows: [], toCreate: [], toUpdate: [], toDeactivate: [] };
  }
  const header = table[0].map((cell) => HEADER_ALIAS[cell.trim().toLowerCase()] ?? "");
  const index = (name: string) => header.indexOf(name as (typeof header)[number]);
  for (const required of ["ref", "community", "purpose", "bedrooms", "bathrooms", "sizeSqft", "priceAed", "furnishing"]) {
    if (index(required) < 0) errors.push({ row: 1, field: required, message: `Missing ${required} column` });
  }
  const rows: ListingCsvRow[] = [];
  const seen = new Set<string>();
  if (errors.length === 0) {
    for (let i = 1; i < table.length; i += 1) {
      const cells = table[i];
      if (cells.every((cell) => cell.trim() === "")) continue;
      const rowNumber = i + 1;
      const get = (name: string) => (index(name) >= 0 ? (cells[index(name)] ?? "") : "").trim();
      const ref = get("ref");
      if (ref) {
        const key = ref.toLowerCase();
        if (seen.has(key)) errors.push({ row: rowNumber, field: "ref", message: `ref ${ref} is repeated in this file` });
        else seen.add(key);
      }
      const parsed = parseDataRow(get, rowNumber, areas, errors);
      if (parsed) rows.push(parsed);
    }
  }
  const existingByRef = new Map(existing.map((row) => [row.ref.toLowerCase(), row]));
  const fileRefs = seen;
  const toCreate = rows.filter((row) => !existingByRef.has(row.ref.toLowerCase())).map((row) => row.ref);
  const toUpdate = rows.filter((row) => existingByRef.has(row.ref.toLowerCase())).map((row) => row.ref);
  const toDeactivate =
    strategy === "replace"
      ? existing.filter((row) => row.active && !fileRefs.has(row.ref.toLowerCase())).map((row) => row.ref)
      : [];
  return { valid: errors.length === 0, errors, rows: errors.length === 0 ? rows : [], toCreate, toUpdate, toDeactivate };
}

function parseDataRow(
  get: (name: string) => string,
  row: number,
  areas: WorkspaceArea[],
  errors: ListingCsvError[],
): ListingCsvRow | null {
  const before = errors.length;
  const ref = get("ref");
  if (!ref) errors.push({ row, field: "ref", message: "ref is required" });
  const communityRaw = get("community");
  const area = communityInAreas(communityRaw, areas);
  if (!area) {
    errors.push({
      row,
      field: "community",
      message: `unknown community ${communityRaw} — add it to areas or fix the row`,
    });
  }
  const purposeRaw = get("purpose").toLowerCase();
  const purpose = purposeRaw === "sale" || purposeRaw === "rent" ? purposeRaw : null;
  if (!purpose) errors.push({ row, field: "purpose", message: "purpose must be sale or rent" });
  const bedrooms = integerField(get("bedrooms"), row, "bedrooms", 0, errors);
  const bathrooms = integerField(get("bathrooms"), row, "bathrooms", 1, errors);
  const sizeSqft = integerField(get("sizeSqft"), row, "sizeSqft", 1, errors);
  const priceAed = integerField(get("priceAed"), row, "priceAed", 1, errors);
  const furnishing = normaliseFurnishing(get("furnishing"));
  if (!furnishing) {
    errors.push({ row, field: "furnishing", message: "furnishing must be Furnished, Unfurnished, or Semi-furnished" });
  }
  const active = parseActive(get("active"), row, errors);
  if (errors.length > before || !purpose || !furnishing || bedrooms == null || bathrooms == null || sizeSqft == null || priceAed == null || !area) {
    return null;
  }
  return {
    ref,
    title: get("title"),
    community: area.name,
    building: get("building"),
    purpose,
    bedrooms,
    bathrooms,
    sizeSqft,
    priceAed,
    furnishing,
    description: get("description"),
    active,
  };
}

function integerField(raw: string, row: number, field: string, min: number, errors: ListingCsvError[]): number | null {
  if (!/^\d+$/.test(raw)) {
    errors.push({ row, field, message: min === 0 ? `${field} must be a whole number, 0 or more` : `${field} must be a positive whole number` });
    return null;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min) {
    errors.push({ row, field, message: min === 0 ? `${field} must be a whole number, 0 or more` : `${field} must be a positive whole number` });
    return null;
  }
  return value;
}

function normaliseFurnishing(raw: string): ListingCsvRow["furnishing"] | null {
  const key = raw.trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (key === "furnished") return "Furnished";
  if (key === "unfurnished") return "Unfurnished";
  if (key === "semifurnished") return "Semi-furnished";
  return null;
}

function parseActive(raw: string, row: number, errors: ListingCsvError[]): boolean {
  if (!raw.trim()) return true;
  const key = raw.trim().toLowerCase();
  if (key === "true" || key === "1" || key === "yes") return true;
  if (key === "false" || key === "0" || key === "no") return false;
  errors.push({ row, field: "active", message: "active must be true or false" });
  return true;
}
