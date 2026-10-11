import { describe, expect, it } from "vitest";
import { checkBusinessHours, normalizeLicence, parseLanguages } from "../src/onboarding/profile";

describe("brokerage profile input", () => {
  it("stores licence digits only", () => {
    expect(normalizeLicence(" 12 34 567 ")).toBe("1234567");
    expect(normalizeLicence("")).toBe("");
    expect(normalizeLicence("   ")).toBe("");
    expect(normalizeLicence("123")).toBeNull();
    expect(normalizeLicence("ORN-1234")).toBeNull();
    expect(normalizeLicence("1".repeat(21))).toBeNull();
    expect(normalizeLicence(12345)).toBeNull();
  });

  it("accepts open-before-close hours and null for closed days", () => {
    const result = checkBusinessHours({ sun: { open: "09:00", close: "18:00" }, fri: null });
    expect(result).toEqual({
      ok: true,
      hours: { sun: { open: "09:00", close: "18:00" }, mon: null, tue: null, wed: null, thu: null, fri: null, sat: null },
    });
  });

  it("names the day that is wrong", () => {
    expect(checkBusinessHours({ mon: { open: "18:00", close: "09:00" } })).toEqual({ ok: false, day: "mon" });
    expect(checkBusinessHours({ tue: { open: "9:00", close: "18:00" } })).toEqual({ ok: false, day: "tue" });
    expect(checkBusinessHours({ wed: { open: "09:00", close: "24:00" } })).toEqual({ ok: false, day: "wed" });
    expect(checkBusinessHours({ thu: "09:00-18:00" })).toEqual({ ok: false, day: "thu" });
    expect(checkBusinessHours([])).toEqual({ ok: false, day: null });
  });

  it("keeps at least one of English and Arabic", () => {
    expect(parseLanguages(["ar", "en", "fr"])).toEqual(["en", "ar"]);
    expect(parseLanguages(["ar"])).toEqual(["ar"]);
    expect(parseLanguages(["fr"])).toBeNull();
    expect(parseLanguages("en")).toBeNull();
  });
});
