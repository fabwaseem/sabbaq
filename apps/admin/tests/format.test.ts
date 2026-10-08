import { describe, expect, it } from "vitest";
import { formatDubai, formatRelative, waMeHref } from "../src/lib/format";

describe("dubai time", () => {
  it("formats an instant in Asia/Dubai and a relative phrase", () => {
    const iso = "2026-10-08T10:00:00.000Z";
    expect(formatDubai(iso)).toContain("14:00");
    expect(formatDubai(iso)).toContain("2026");
    expect(formatDubai(iso)).toContain("Oct");
    const now = Date.parse(iso) + 2 * 60 * 60 * 1000;
    expect(formatRelative(iso, now)).toBe("2 hours ago");
    expect(formatRelative(iso, Date.parse(iso) + 10_000)).toBe("just now");
  });

  it("builds a wa.me link from an E.164 number", () => {
    expect(waMeHref("+971 50 123 4567")).toBe("https://wa.me/971501234567");
    expect(waMeHref("123")).toBeNull();
    expect(waMeHref("+97150123456789012")).toBeNull();
  });
});
