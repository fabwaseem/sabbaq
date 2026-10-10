import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EMPTY_SERIES, TimeSeries, formatStat } from "../src/components/charts";

describe("charts", () => {
  it("renders the empty label for a null series and never NaN", () => {
    const html = renderToStaticMarkup(createElement(TimeSeries, { points: null }));
    expect(html).toContain(EMPTY_SERIES);
    expect(html).not.toContain("NaN");
    expect(formatStat(Number.NaN)).toBe("—");
    expect(formatStat(null)).not.toContain("NaN");
  });
});
