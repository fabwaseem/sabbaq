import { describe, expect, it } from "vitest";
import {
  ANY_AREA,
  DEMO_AREAS,
  DEMO_BUSINESS_HOURS,
  VIEWING_SLOTS,
  applySelection,
  areaPickerRows,
  calendarDate,
  dubaiQuietHours,
  formatConfirmedViewingTime,
  isAfterHours,
  parseClosedDates,
  viewingReminderAt,
  viewingStartsAt,
  generateViewingSlots,
  isCalendarDate,
  matchArea,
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
    const closed = generateViewingSlots({
      now: new Date("2026-10-09T06:00:00Z"),
      timeZone: "Asia/Dubai",
      hours: DEMO_BUSINESS_HOURS,
      rules: { slotMinutes: 60, minNoticeMinutes: 60, maxDaysAhead: 14, maxOffered: 3 },
      closedDates: { dates: ["2026-10-10"] },
    });
    expect(closed.map((slot) => slot.id)).toEqual(["slot:20261011T0900", "slot:20261012T0900", "slot:20261013T0900"]);
    const fixed = viewingSlotsFor({
      now: new Date("2026-10-09T06:00:00Z"),
      timeZone: "Asia/Dubai",
      hours: DEMO_BUSINESS_HOURS,
      rules: { slotMinutes: 60, minNoticeMinutes: 60, maxDaysAhead: 14, maxOffered: 3, fixedDemoSlots: true },
      closedDates: { dates: ["2026-10-10"] },
    });
    expect(fixed.map((slot) => slot.id)).toEqual(VIEWING_SLOTS.map((slot) => slot.id));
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
      closedDates: { dates: ["2026-10-11"] },
    });
    expect(slots.map((slot) => slot.id)).toEqual(["slot:20261010T1000", "slot:20261012T0900", "slot:20261013T0900"]);
  });

  it("keeps only real calendar dates for holidays", () => {
    expect(parseClosedDates({ dates: ["2026-12-02", "2026-12-02", "2026-02-30", "2026-1-01", " 2026-01-01 "] })?.dates).toEqual([
      "2026-01-01",
      "2026-12-02",
    ]);
    expect(parseClosedDates("2026-12-02")).toBeNull();
    expect(isCalendarDate("2028-02-29")).toBe(true);
    expect(isCalendarDate("2027-02-29")).toBe(false);
  });

  it("formats the time stored at confirmation and does not re-resolve a relative slot", () => {
    const monday = new Date("2026-10-05T06:00:00Z");
    const tuesday = new Date("2026-10-06T08:00:00Z");
    const startsAt = viewingStartsAt("slot:tomorrow_10", monday);
    expect(startsAt).toBe("2026-10-06T10:00:00+04:00");
    const booked = { slotId: "slot:tomorrow_10", status: "confirmed" as const, startsAt };
    expect(formatConfirmedViewingTime(booked, "en")).toBe("Tuesday 6 October at 10:00");
    expect(formatConfirmedViewingTime(booked, "ar")).toBe("الثلاثاء، 6 أكتوبر في 10:00");
    expect(formatConfirmedViewingTime({ ...booked, startsAt }, "en")).toBe("Tuesday 6 October at 10:00");
    expect(viewingStartsAt("slot:tomorrow_10", tuesday)).toBe("2026-10-07T10:00:00+04:00");
    expect(formatConfirmedViewingTime(booked, "en")).not.toBe("Wednesday 7 October at 10:00");
    const saturday = "2026-10-10T11:00:00+04:00";
    expect(viewingReminderAt(saturday, new Date("2026-10-08T06:00:00Z"))?.toISOString()).toBe("2026-10-09T05:00:00.000Z");
    expect(viewingReminderAt(saturday, new Date("2026-10-09T06:00:00Z"))?.toISOString()).toBe("2026-10-10T05:00:00.000Z");
    expect(viewingReminderAt(saturday, new Date("2026-10-10T06:00:00Z"))).toBeNull();
    expect(dubaiQuietHours(new Date("2026-10-09T17:00:00Z"))).toBe(true);
    expect(dubaiQuietHours(new Date("2026-10-09T19:50:00Z"))).toBe(true);
    expect(dubaiQuietHours(new Date("2026-10-09T03:59:00Z"))).toBe(true);
    expect(dubaiQuietHours(new Date("2026-10-09T04:00:00Z"))).toBe(false);
    expect(dubaiQuietHours(new Date("2026-10-09T05:00:00Z"))).toBe(false);
    expect(calendarDate(new Date(saturday), "Asia/Dubai")).toBe("2026-10-10");

    expect(formatConfirmedViewingTime(null, "en")).toBeNull();
    expect(formatConfirmedViewingTime({ slotId: "slot:tomorrow_10", status: "pending", startsAt }, "en")).toBeNull();
    expect(formatConfirmedViewingTime({ slotId: "slot:tomorrow_10", status: "confirmed" }, "en")).toBeNull();
    expect(formatConfirmedViewingTime({ slotId: "slot:20261010T1100", status: "confirmed" }, "en")).toBeNull();
    expect(formatConfirmedViewingTime({ status: "confirmed", startsAt: "2026-10-10T11:00:00+04:00" }, "en")).toBe(
      "Saturday 10 October at 11:00",
    );
    expect(formatConfirmedViewingTime({ status: "confirmed", startsAt: "2026-10-10T11:00:00+04:00" }, "ar")).toBe(
      "السبت، 10 أكتوبر في 11:00",
    );
  });
});

describe("viewing reminder time", () => {
  it("books 23:50 for tomorrow 10:00 and sends at 09:00 on the viewing day", () => {
    expect(viewingReminderAt("2026-10-10T10:00:00+04:00", new Date("2026-10-09T19:50:00Z"))?.toISOString()).toBe(
      "2026-10-10T05:00:00.000Z",
    );
  });

  it("books Monday for Wednesday and sends at 09:00 Dubai the day before", () => {
    expect(viewingReminderAt("2026-10-07T11:00:00+04:00", new Date("2026-10-05T06:00:00Z"))?.toISOString()).toBe(
      "2026-10-06T05:00:00.000Z",
    );
  });

  it("skips a viewing booked two hours ahead", () => {
    expect(viewingReminderAt("2026-10-09T15:00:00+04:00", new Date("2026-10-09T09:00:00Z"))).toBeNull();
  });
});

describe("after hours", () => {
  const dubai = "Asia/Dubai";
  const mondayOpen = new Date("2026-10-05T06:00:00Z");
  const mondayEarly = new Date("2026-10-05T04:30:00Z");
  const friday = new Date("2026-10-09T06:00:00Z");

  it("uses office hours when the calendar is empty", () => {
    expect(isAfterHours(mondayOpen, DEMO_BUSINESS_HOURS, dubai, null)).toBe(false);
    expect(isAfterHours(mondayEarly, DEMO_BUSINESS_HOURS, dubai, null)).toBe(true);
    expect(isAfterHours(friday, DEMO_BUSINESS_HOURS, dubai)).toBe(true);
    expect(parseClosedDates(null)).toBeNull();
    expect(parseClosedDates({})).toBeNull();
  });

  it("closes a holiday all day and uses Ramadan hours inside the range", () => {
    const closed = {
      dates: ["2026-10-05", "not-a-date"],
      ramadan: { from: "2026-03-01", to: "2026-03-29", open: "09:00", close: "15:00" },
    };
    expect(parseClosedDates(closed)?.dates).toEqual(["2026-10-05"]);
    expect(isAfterHours(mondayOpen, DEMO_BUSINESS_HOURS, dubai, parseClosedDates(closed))).toBe(true);
    const ramadanMorning = new Date("2026-03-02T05:30:00Z");
    const ramadanLate = new Date("2026-03-02T12:00:00Z");
    const parsed = parseClosedDates(closed);
    expect(isAfterHours(ramadanMorning, DEMO_BUSINESS_HOURS, dubai, parsed)).toBe(false);
    expect(isAfterHours(ramadanLate, DEMO_BUSINESS_HOURS, dubai, parsed)).toBe(true);
    expect(isAfterHours(new Date("2026-04-06T06:00:00Z"), DEMO_BUSINESS_HOURS, dubai, parsed)).toBe(false);
  });
});
