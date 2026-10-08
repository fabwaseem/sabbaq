import { describe, expect, it } from "vitest";
import { DEMO_AREAS, LISTING_TEMPLATE_CSV, planListingImport } from "../src";

const header = "ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description,active";

function row(overrides: Partial<Record<string, string>> = {}): string {
  const cells = {
    ref: "NEW-1",
    title: "Flat",
    community: "JVC",
    building: "Tower",
    purpose: "sale",
    bedrooms: "2",
    bathrooms: "2",
    sizeSqft: "900",
    priceAed: "1000000",
    furnishing: "Furnished",
    description: "A flat",
    active: "true",
    ...overrides,
  };
  return [cells.ref, cells.title, cells.community, cells.building, cells.purpose, cells.bedrooms, cells.bathrooms, cells.sizeSqft, cells.priceAed, cells.furnishing, cells.description, cells.active].join(",");
}

describe("listing csv import", () => {
  it("parses the template, quoted commas, newlines, a BOM, and CRLF", () => {
    const plan = planListingImport(LISTING_TEMPLATE_CSV, DEMO_AREAS, [], "replace");
    expect(plan.valid).toBe(true);
    expect(plan.rows.map((item) => item.ref)).toEqual(["JVC-S-2-01", "MAR-R-ST-02"]);
    expect(plan.rows[1]?.bedrooms).toBe(0);
    expect(plan.toCreate).toEqual(["JVC-S-2-01", "MAR-R-ST-02"]);

    const messy = `\uFEFF${header}\r\n"AA-1","Tower, with comma","marina","Bay\nHouse",rent,1,1,500,80000,semi furnished,"line\ntwo",\r\n`;
    const parsed = planListingImport(messy, DEMO_AREAS, [{ ref: "AA-1", active: true }], "upsert");
    expect(parsed.valid).toBe(true);
    expect(parsed.rows[0]).toMatchObject({
      ref: "AA-1",
      title: "Tower, with comma",
      community: "Dubai Marina",
      building: "Bay\nHouse",
      purpose: "rent",
      furnishing: "Semi-furnished",
      description: "line\ntwo",
      active: true,
    });
    expect(parsed.toUpdate).toEqual(["AA-1"]);
    expect(parsed.toDeactivate).toEqual([]);
  });

  it("rejects an unknown community instead of sending it to JVC", () => {
    const plan = planListingImport(`${header}\n${row({ community: "Arabian Ranches", ref: "AR-1" })}`, DEMO_AREAS, [], "replace");
    expect(plan.valid).toBe(false);
    expect(plan.rows).toEqual([]);
    expect(plan.errors).toContainEqual({
      row: 2,
      field: "community",
      message: "unknown community Arabian Ranches — add it to areas or fix the row",
    });
    expect(JSON.stringify(plan)).not.toContain('"community":"JVC"');
  });

  it("checks numbers, purpose, furnishing, duplicate refs, and replace deactivation", () => {
    const csv = [
      header,
      row({ ref: "A-1", bedrooms: "0", bathrooms: "0", purpose: "lease", furnishing: "luxury", priceAed: "-1" }),
      row({ ref: "A-1", sizeSqft: "1.5" }),
    ].join("\n");
    const plan = planListingImport(csv, DEMO_AREAS, [
      { ref: "A-1", active: true },
      { ref: "OLD-1", active: true },
      { ref: "OLD-2", active: false },
    ], "replace");
    expect(plan.valid).toBe(false);
    expect(plan.errors.map((error) => `${error.row}:${error.field}`)).toEqual([
      "2:purpose",
      "2:bathrooms",
      "2:priceAed",
      "2:furnishing",
      "3:ref",
      "3:sizeSqft",
    ]);
    expect(plan.toDeactivate).toEqual(["OLD-1"]);
  });
});
