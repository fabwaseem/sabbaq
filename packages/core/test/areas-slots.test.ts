import { describe, expect, it } from "vitest";
import {
  ANY_AREA,
  DEMO_AREAS,
  DEMO_BUSINESS_HOURS,
  VIEWING_SLOTS,
  applySelection,
  areaPickerRows,
  generateViewingSlots,
  isCalendarDate,
  matchArea,
  parseClosedDates,
  nextQuestion,
  rankListings,
  viewingSlotsFor,
  type Listing,
  type WorkspaceArea,
} from "../src";

describe("workspace areas", () => {
  it("keeps the demo picker order and Arabic titles", () => {
    expect(areaPickerRows(DEMO_AREAS, "en").map((row) => row.title)).toEqual([
      "JVC",
      "Dubai Marina",
      "Downtown",
      "Business Bay",
      "Dubai Hills",
    ]);
    expect(areaPickerRows(DEMO_AREAS, "ar").map((row) => row.id)).toEqual([
      "area:jvc",
      "area:marina",
      "area:downtown",
      "area:business_bay",
      "area:dubai_hills",
    ]);
    expect(areaPickerRows(DEMO_AREAS, "ar").find((row) => row.id === "area:marina")?.title).toBe("دبي مارينا");
  });

  it("shows the nine busiest areas and Other when there are more than ten", () => {
    const areas: WorkspaceArea[] = Array.from({ length: 12 }, (_, index) => ({
      name: `Area ${index + 1}`,
      aliases: [],
    }));
    const counts: Record<string, number> = {};
    areas.forEach((area, index) => {
      counts[area.name] = index;
    });
    const rows = areaPickerRows(areas, "en", counts);
    expect(rows).toHaveLength(10);
    expect(rows[0]?.title).toBe("Area 12");
    expect(rows[8]?.title).toBe("Area 4");
    expect(rows[9]).toEqual({ id: "area:other", title: "Other" });
    expect(areaPickerRows(areas, "ar", counts)[9]?.title).toBe("أخرى");
  });

  it("clamps a row title to 24 characters and treats Other as any area", () => {
    const title = areaPickerRows([{ name: "Business Bay Residences North", aliases: [] }], "en")[0]?.title ?? "";
    expect(Array.from(title)).toHaveLength(24);
    expect(title.endsWith("…")).toBe(true);
    const picked = applySelection(
      { intent: "buy", budgetMinAed: 0, budgetMaxAed: 2_000_000 },
      "area:other",
    );
    expect(picked.qualification.area).toBe(ANY_AREA);
    expect(nextQuestion(picked.qualification)).toBe("bedrooms");
    const flat = (community: string, ref: string): Listing => ({
      ref,
      title: ref,
      community,
      building: "Crest",
      purpose: "sale",
      bedrooms: 1,
      bathrooms: 1,
      sizeSqft: 800,
      priceAed: 900_000,
      furnishing: "Furnished",
      description: "A flat",
    });
    expect(rankListings(picked.qualification, [flat("JVC", "A"), flat("Downtown", "B")]).map((row) => row.listing.ref).sort()).toEqual([
      "A",
      "B",
    ]);
  });

  it("matches the demo aliases and a custom area without mixing them", () => {
    expect(matchArea("something in the marina")).toBe("Dubai Marina");
    expect(matchArea("jvc and downtown")).toBeNull();
    const custom: WorkspaceArea[] = [...DEMO_AREAS, { name: "Palm Jumeirah", aliases: ["palm"] }];
    expect(matchArea("a villa on the palm", custom)).toBe("Palm Jumeirah");
    expect(matchArea("palm and marina", custom)).toBeNull();
  });
});

describe("viewing slots", () => {
  it("keeps the three fixed demo slots when the flag is set", () => {
    const slots = viewingSlotsFor({
      now: new Date("2026-10-08T04:00:00Z"),
      timeZone: "Asia/Dubai",
      hours: DEMO_BUSINESS_HOURS,
      rules: { slotMinutes: 60, minNoticeMinutes: 60, maxDaysAhead: 14, maxOffered: 3, fixedDemoSlots: true },
    });
    expect(slots.map((slot) => slot.id)).toEqual(VIEWING_SLOTS.map((slot) => slot.id));
  });

  it("offers one slot on each of the next open days, with a date in both languages", () => {
    const slots = generateViewingSlots({
      now: new Date("2026-10-09T06:00:00Z"),
      timeZone: "Asia/Dubai",
      hours: DEMO_BUSINESS_HOURS,
      rules: { slotMinutes: 60, minNoticeMinutes: 60, maxDaysAhead: 14, maxOffered: 3 },
    });
    expect(slots.map((slot) => slot.id)).toEqual(["slot:20261010T1000", "slot:20261011T0900", "slot:20261012T0900"]);
    expect(slots[0]?.labelEn).toBe("Saturday 10 Oct at 10:00");
    expect(slots[0]?.labelAr).toBe("السبت 10 أكتوبر الساعة 10:00");
    expect(slots[1]?.labelEn).toContain("Sunday 11");
    expect(slots[2]?.titleAr).toContain("الاثنين");
    expect(VIEWING_SLOTS.map((slot) => slot.labelEn)).toEqual([
      "tomorrow at 10:00 GST",
      "tomorrow at 16:00 GST",
      "Saturday at 11:00 GST",
    ]);
  });

  it("skips a holiday and offers the next open day instead", () => {
    const slots = generateViewingSlots({
      now: new Date("2026-10-09T06:00:00Z"),
      timeZone: "Asia/Dubai",
      hours: DEMO_BUSINESS_HOURS,
      rules: { slotMinutes: 60, minNoticeMinutes: 60, maxDaysAhead: 14, maxOffered: 3 },
      closedDates: ["2026-10-11"],
    });
    expect(slots.map((slot) => slot.id)).toEqual(["slot:20261010T1000", "slot:20261012T0900", "slot:20261013T0900"]);
  });

  it("keeps only real calendar dates for holidays", () => {
    expect(parseClosedDates(["2026-12-02", "2026-12-02", "2026-02-30", "2026-1-01", 7, " 2026-01-01 "])).toEqual([
      "2026-01-01",
      "2026-12-02",
    ]);
    expect(parseClosedDates("2026-12-02")).toEqual([]);
    expect(isCalendarDate("2028-02-29")).toBe(true);
    expect(isCalendarDate("2027-02-29")).toBe(false);
  });
});
