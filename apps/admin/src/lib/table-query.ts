export const TABLE_PAGE_SIZES = [25, 50, 100] as const;
export type TablePageSize = (typeof TABLE_PAGE_SIZES)[number];

export const TABLE_QUERY_MAX = 80;

const PAGE_MAX = 10_000;
const FILTERS_MAX = 2_000;

export type TableDir = "asc" | "desc";

export type TableQuery = {
  page: number;
  pageSize: TablePageSize;
  sort: string | null;
  dir: TableDir;
  q: string;
  filters: Record<string, string>;
};

export type TableQueryInput = Record<string, string | string[] | undefined>;

export type TableQueryOptions = {
  sortKeys?: readonly string[];
  filterKeys?: readonly string[];
};

export type TableQueryResult = { ok: true; value: TableQuery } | { ok: false; error: "query_too_long" };

function one(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" ? raw.trim() : "";
}

function pageOf(raw: string): number {
  if (!raw) return 1;
  if (!/^\d+$/.test(raw)) return 1;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return 1;
  return Math.min(parsed, PAGE_MAX);
}

function pageSizeOf(raw: string): TablePageSize {
  const parsed = Number(raw);
  return (TABLE_PAGE_SIZES as readonly number[]).includes(parsed) ? (parsed as TablePageSize) : 25;
}

function columnId(value: string, allow: readonly string[] | undefined): string | null {
  if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(value)) return null;
  if (!allow || !allow.includes(value)) return null;
  return value;
}

function filtersOf(raw: string, allow: readonly string[] | undefined): Record<string, string> {
  if (!raw || raw.length > FILTERS_MAX) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const filters: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    const id = columnId(key, allow);
    if (!id) continue;
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") continue;
    const text = String(value).trim();
    if (!text || text.length > TABLE_QUERY_MAX) continue;
    filters[id] = text;
  }
  return filters;
}

export function parseTableQuery(input: TableQueryInput, options: TableQueryOptions = {}): TableQueryResult {
  const q = one(input.q);
  if (q.length > TABLE_QUERY_MAX) return { ok: false, error: "query_too_long" };
  const dirRaw = one(input.dir);
  const dir: TableDir = dirRaw === "asc" ? "asc" : "desc";
  return {
    ok: true,
    value: {
      page: pageOf(one(input.page)),
      pageSize: pageSizeOf(one(input.pageSize)),
      sort: columnId(one(input.sort), options.sortKeys),
      dir,
      q,
      filters: filtersOf(one(input.filters), options.filterKeys),
    },
  };
}

export function tableQueryHref(path: string, query: TableQuery, patch: Partial<TableQuery> = {}): string {
  const next: TableQuery = { ...query, filters: { ...query.filters }, ...patch };
  const params = new URLSearchParams();
  if (next.page > 1) params.set("page", String(next.page));
  if (next.pageSize !== 25) params.set("pageSize", String(next.pageSize));
  if (next.sort) {
    params.set("sort", next.sort);
    params.set("dir", next.dir);
  }
  if (next.q) params.set("q", next.q);
  if (Object.keys(next.filters).length > 0) params.set("filters", JSON.stringify(next.filters));
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

/** CSV uses the same filter and sort. page and pageSize are left off so they cannot raise the cap. */
export function tableExportHref(path: string, query: TableQuery): string {
  const params = new URLSearchParams();
  params.set("format", "csv");
  if (query.sort) {
    params.set("sort", query.sort);
    params.set("dir", query.dir);
  }
  if (query.q) params.set("q", query.q);
  if (Object.keys(query.filters).length > 0) params.set("filters", JSON.stringify(query.filters));
  return `${path}?${params.toString()}`;
}
