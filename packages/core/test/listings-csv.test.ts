import { describe, expect, it } from "vitest";
import { classifyListingFeed, DEMO_AREAS, LISTING_TEMPLATE_CSV, planListingImport, validateListingInput } from "../src";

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
      code: "unknown_area",
      value: "Arabian Ranches",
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

  it("reads permits, and a missing or expired permit is a warning, not a row error", () => {
    const permitHeader = `${header},Permit Number,permit_expires_on`;
    const csv = [
      permitHeader,
      `${row({ ref: "P-1" })},71000001,2027-01-31`,
      `${row({ ref: "P-2" })},,`,
      `${row({ ref: "P-3" })},71000003,2026-01-01`,
    ].join("\n");
    const plan = planListingImport(csv, DEMO_AREAS, [], "upsert", "2026-10-09");
    expect(plan.valid).toBe(true);
    expect(plan.errors).toEqual([]);
    expect(plan.rows.map((item) => [item.ref, item.permitNumber, item.permitExpiresOn])).toEqual([
      ["P-1", "71000001", "2027-01-31"],
      ["P-2", null, null],
      ["P-3", "71000003", "2026-01-01"],
    ]);
    expect(plan.missingPermits).toBe(2);
    expect(plan.warnings.map((warning) => `${warning.row}:${warning.field}`)).toEqual(["3:permitNumber", "4:permitExpiresOn"]);
  });

  it("leaves permits untouched when the file has no permit column", () => {
    const plan = planListingImport(`${header}\n${row()}`, DEMO_AREAS, [], "upsert", "2026-10-09");
    expect(plan.valid).toBe(true);
    expect(plan.rows[0]).not.toHaveProperty("permitNumber");
    expect(plan.rows[0]).not.toHaveProperty("permitExpiresOn");
    expect(plan.missingPermits).toBe(1);
  });

  it("rejects a bad permit date", () => {
    const plan = planListingImport(`${header},permitNumber,permitExpiresOn\n${row()},71000001,31/12/2027`, DEMO_AREAS, [], "upsert");
    expect(plan.valid).toBe(false);
    expect(plan.errors.map((error) => error.field)).toEqual(["permitExpiresOn"]);
  });

  it("validates one manual listing, including purpose", () => {
    const base = {
      ref: "M-1",
      title: "Flat",
      community: "marina",
      building: "",
      purpose: "rent",
      bedrooms: 1,
      bathrooms: "1",
      sizeSqft: 700,
      priceAed: 95000,
      furnishing: "furnished",
      description: "",
      permitNumber: "71000009",
      permitExpiresOn: "2027-03-01",
    };
    const ok = validateListingInput(base, DEMO_AREAS);
    expect(ok).toMatchObject({ ok: true, row: { community: "Dubai Marina", furnishing: "Furnished", bedrooms: 1, active: true } });
    const bad = validateListingInput({ ...base, purpose: "lease", priceAed: 0 }, DEMO_AREAS);
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.errors.map((error) => error.field)).toEqual(["purpose", "priceAed"]);
    expect(validateListingInput({ ...base, permitNumber: "" }, DEMO_AREAS)).toMatchObject({ ok: true, row: { permitNumber: null } });
  });

  it("classifies a feed body without guessing at portal XML", () => {
    expect(classifyListingFeed(LISTING_TEMPLATE_CSV)).toBe("csv");
    expect(classifyListingFeed(`\uFEFF  ${header}\r\n${row()}`)).toBe("csv");
    expect(classifyListingFeed('<?xml version="1.0"?><list><property/></list>')).toBe("xml");
    expect(classifyListingFeed("name,price\nA,1")).toBe("unknown");
    expect(classifyListingFeed("")).toBe("unknown");
  });
});
