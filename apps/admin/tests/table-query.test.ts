import { describe, expect, it } from "vitest";
import { parseTableQuery, tableExportHref } from "../src/lib/table-query";

const options = { sortKeys: ["createdAt", "name"], filterKeys: ["status", "plan"] };

describe("table query", () => {
  it("turns a page below 1 into 1", () => {
    expect(parseTableQuery({ page: "0" }, options)).toMatchObject({ ok: true, value: { page: 1 } });
    expect(parseTableQuery({ page: "-3" }, options)).toMatchObject({ ok: true, value: { page: 1 } });
    expect(parseTableQuery({}, options)).toMatchObject({ ok: true, value: { page: 1, pageSize: 25 } });
  });

  it("keeps page size to 25, 50, or 100", () => {
    for (const [raw, expected] of [
      ["10", 25],
      ["1000", 25],
      ["50", 50],
      ["100", 100],
    ] as const) {
      const result = parseTableQuery({ pageSize: raw }, options);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.pageSize).toBe(expected);
    }
  });

  it("rejects a query longer than 80 characters", () => {
    const result = parseTableQuery({ q: "x".repeat(81) }, options);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("query_too_long");
    expect(parseTableQuery({ q: "x".repeat(80) }, options)).toMatchObject({ ok: true, value: { q: "x".repeat(80) } });
  });

  it("drops unknown filter keys", () => {
    const filters = JSON.stringify({ status: "active", secret: "no", plan: "growth" });
    const result = parseTableQuery({ filters }, options);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.filters).toEqual({ status: "active", plan: "growth" });
  });

  it("exports the filter without a page size that could raise the cap", () => {
    const parsed = parseTableQuery({ q: "marina", pageSize: "100", page: "4", sort: "name", dir: "asc" }, options);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const href = tableExportHref("/workspaces", parsed.value);
    expect(href).toContain("format=csv");
    expect(href).toContain("q=marina");
    expect(href).not.toContain("pageSize");
    expect(href).not.toContain("page=");
  });
});
