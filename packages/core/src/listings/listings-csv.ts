import type { AgentCsvError } from "./agents-csv";
import { communityInAreas, type WorkspaceArea } from "../leads/areas";
import { isCalendarDate } from "./slots";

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
  /** Undefined when the file has no permit column, so an update keeps the stored permit. */
  permitNumber?: string | null;
  /** YYYY-MM-DD. */
  permitExpiresOn?: string | null;
}

export type ListingCsvError = AgentCsvError;

export interface ExistingListingRef {
  ref: string;
  active: boolean;
}

export interface ListingImportPlan {
  valid: boolean;
  errors: ListingCsvError[];
  /** Missing or expired permits. They never block an import. */
  warnings: ListingCsvError[];
  missingPermits: number;
  rows: ListingCsvRow[];
  toCreate: string[];
  toUpdate: string[];
  toDeactivate: string[];
}

export const LISTING_TEMPLATE_CSV = [
  "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active,permitNumber,permitExpiresOn",
  "JVC-S-2-01,2BR apartment,JVC,Example Tower,sale,2,2,1180,1150000,Furnished,Mid-floor 2-bedroom with pool view.,true,7112345678,2027-12-31",
  "MAR-R-ST-02,Studio,Dubai Marina,Example Residences,rent,0,1,460,72000,Unfurnished,Annual rent. Studio near the tram.,true,7198765432,2027-12-31",
].join("\n");

export const MAX_PERMIT_LENGTH = 40;

const HEADER_ALIAS: Record<string, keyof ListingCsvRow> = {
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
  permitnumber: "permitNumber",
  permit: "permitNumber",
  trakheesi: "permitNumber",
  permitexpireson: "permitExpiresOn",
  permitexpiry: "permitExpiresOn",
  permitexpires: "permitExpiresOn",
};

const REQUIRED_FIELDS = ["ref", "community", "purpose", "bedrooms", "bathrooms", "sizeSqft", "priceAed", "furnishing"];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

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
  today: string = todayIso(),
): ListingImportPlan {
  const table = parseCsvTable(csv);
  const errors: ListingCsvError[] = [];
  const warnings: ListingCsvError[] = [];
  const empty = { warnings, missingPermits: 0, rows: [], toCreate: [], toUpdate: [], toDeactivate: [] };
  if (table.length === 0) {
    return { valid: false, errors: [{ row: 1, field: "header", code: "no_header", message: "The file has no header row" }], ...empty };
  }
  const header = table[0].map((cell) => HEADER_ALIAS[cell.trim().toLowerCase().replace(/[\s_-]+/g, "")] ?? "");
  const index = (name: string) => header.indexOf(name as (typeof header)[number]);
  for (const required of REQUIRED_FIELDS) {
    if (index(required) < 0) errors.push({ row: 1, field: required, code: "missing_column", value: required, message: `Missing ${required} column` });
  }
  const permitColumns = index("permitNumber") >= 0;
  const rows: ListingCsvRow[] = [];
  const seen = new Set<string>();
  let missingPermits = 0;
  if (errors.length === 0) {
    for (let i = 1; i < table.length; i += 1) {
      const cells = table[i];
      if (cells.every((cell) => cell.trim() === "")) continue;
      const rowNumber = i + 1;
      const get = (name: string) => (index(name) >= 0 ? (cells[index(name)] ?? "") : "").trim();
      const ref = get("ref");
      if (ref) {
        const key = ref.toLowerCase();
        if (seen.has(key)) errors.push({ row: rowNumber, field: "ref", code: "repeated", value: ref, message: `ref ${ref} is repeated in this file` });
        else seen.add(key);
      }
      const parsed = parseDataRow(get, rowNumber, areas, errors, { permitColumns, expiryColumn: index("permitExpiresOn") >= 0 });
      if (!parsed) continue;
      rows.push(parsed);
      const warning = permitWarning(parsed, rowNumber, today);
      if (warning) {
        warnings.push(warning);
        missingPermits += 1;
      }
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
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    missingPermits,
    rows: errors.length === 0 ? rows : [],
    toCreate,
    toUpdate,
    toDeactivate,
  };
}

export type ListingFeedKind = "csv" | "xml" | "unknown";

/**
 * What a feed URL returned. Only our CSV columns are a recognised feed. Portal XML
 * (Property Finder, Bayut, Dubizzle) has no published schema here, so it is reported, not guessed at.
 */
export function classifyListingFeed(body: string): ListingFeedKind {
  const text = body.replace(/^\uFEFF/, "").trimStart();
  if (!text) return "unknown";
  if (text.startsWith("<")) return "xml";
  const header = parseCsvTable(text.split(/\r?\n/, 1)[0] ?? "")[0] ?? [];
  const fields = new Set(header.map((cell) => HEADER_ALIAS[cell.trim().toLowerCase().replace(/[\s_-]+/g, "")]).filter(Boolean));
  return REQUIRED_FIELDS.every((field) => fields.has(field as keyof ListingCsvRow)) ? "csv" : "unknown";
}

/** A permit that is missing, or expired before `today` (YYYY-MM-DD). */
export function permitWarning(
  row: Pick<ListingCsvRow, "ref" | "permitNumber" | "permitExpiresOn">,
  rowNumber: number,
  today: string = todayIso(),
): ListingCsvError | null {
  if (!row.permitNumber) {
    return {
      row: rowNumber,
      field: "permitNumber",
      code: "permit_missing",
      value: row.ref,
      message: `${row.ref} has no permit number. The assistant will not describe it.`,
    };
  }
  if (row.permitExpiresOn && row.permitExpiresOn < today) {
    return {
      row: rowNumber,
      field: "permitExpiresOn",
      code: "permit_expired",
      value: row.permitExpiresOn,
      message: `${row.ref} permit expired on ${row.permitExpiresOn}. The assistant will not describe it.`,
    };
  }
  return null;
}

export type ListingInputResult = { ok: true; row: ListingCsvRow } | { ok: false; errors: ListingCsvError[] };

/** One listing from a form, with the same rules as a CSV row. Numbers may arrive as numbers or strings. */
export function validateListingInput(input: Record<string, unknown>, areas: WorkspaceArea[]): ListingInputResult {
  const get = (name: string) => {
    const value = input[name];
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "boolean") return String(value);
    return typeof value === "string" ? value.trim() : "";
  };
  const errors: ListingCsvError[] = [];
  const row = parseDataRow(get, 1, areas, errors, { permitColumns: true, expiryColumn: true });
  return row && errors.length === 0 ? { ok: true, row } : { ok: false, errors };
}

function parseDataRow(
  get: (name: string) => string,
  row: number,
  areas: WorkspaceArea[],
  errors: ListingCsvError[],
  permits: { permitColumns: boolean; expiryColumn: boolean } = { permitColumns: false, expiryColumn: false },
): ListingCsvRow | null {
  const before = errors.length;
  const ref = get("ref");
  if (!ref) errors.push({ row, field: "ref", code: "required", message: "ref is required" });
  const communityRaw = get("community");
  const area = communityInAreas(communityRaw, areas);
  if (!area) {
    errors.push({
      row,
      field: "community",
      code: "unknown_area",
      value: communityRaw,
      message: `unknown community ${communityRaw} — add it to areas or fix the row`,
    });
  }
  const purposeRaw = get("purpose").toLowerCase();
  const purpose = purposeRaw === "sale" || purposeRaw === "rent" ? purposeRaw : null;
  if (!purpose) errors.push({ row, field: "purpose", code: "invalid_purpose", message: "purpose must be sale or rent" });
  const bedrooms = integerField(get("bedrooms"), row, "bedrooms", 0, errors);
  const bathrooms = integerField(get("bathrooms"), row, "bathrooms", 1, errors);
  const sizeSqft = integerField(get("sizeSqft"), row, "sizeSqft", 1, errors);
  const priceAed = integerField(get("priceAed"), row, "priceAed", 1, errors);
  const furnishing = normaliseFurnishing(get("furnishing"));
  if (!furnishing) {
    errors.push({ row, field: "furnishing", code: "invalid_furnishing", message: "furnishing must be Furnished, Unfurnished, or Semi-furnished" });
  }
  const active = parseActive(get("active"), row, errors);
  const permitNumber = get("permitNumber");
  if (permitNumber.length > MAX_PERMIT_LENGTH || /[\u0000-\u001f]/.test(permitNumber)) {
    errors.push({
      row,
      field: "permitNumber",
      code: "permit_too_long",
      value: String(MAX_PERMIT_LENGTH),
      message: `permitNumber must be ${MAX_PERMIT_LENGTH} characters or fewer`,
    });
  }
  const expiry = get("permitExpiresOn");
  if (expiry && !isCalendarDate(expiry)) {
    errors.push({ row, field: "permitExpiresOn", code: "invalid_date", message: "permitExpiresOn must be a date like 2027-12-31" });
  }
  if (errors.length > before || !purpose || !furnishing || bedrooms == null || bathrooms == null || sizeSqft == null || priceAed == null || !area) {
    return null;
  }
  const permitFields: Pick<ListingCsvRow, "permitNumber" | "permitExpiresOn"> = {};
  if (permits.permitColumns) permitFields.permitNumber = permitNumber || null;
  if (permits.expiryColumn) permitFields.permitExpiresOn = expiry || null;
  return {
    ...permitFields,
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
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < min) {
    errors.push(
      min === 0
        ? { row, field, code: "whole_number", message: `${field} must be a whole number, 0 or more` }
        : { row, field, code: "positive_number", message: `${field} must be a positive whole number` },
    );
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
  errors.push({ row, field: "active", code: "invalid_active", message: "active must be true or false" });
  return true;
}
