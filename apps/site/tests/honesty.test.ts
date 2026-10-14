import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getCopy, getFormCopy } from "@/lib/copy";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "copy.json" || name === "node_modules") return [];
    if (statSync(path).isDirectory()) return files(path);
    if (/\.(tsx|ts|css)$/.test(name)) return [path];
    return [];
  });
}

describe("honesty and placeholders", () => {
  it("keeps claims and placeholder tokens out of the rendered copy and the components", () => {
    const blob = JSON.stringify({ en: getCopy("en"), ar: getCopy("ar"), fen: getFormCopy("en"), far: getFormCopy("ar") });
    for (const banned of ["under a second", "1.3 s", "1.3s", "3–5 s", "3-5 s", "testimonial", "trusted by"]) {
      expect(blob.toLowerCase()).not.toContain(banned);
    }
    expect(blob).toContain("$199");
    expect(blob).toContain('"amt":"399"');
    expect(blob).toContain("$799");
    expect(blob).toContain("$1,349");
    expect(blob).not.toContain("AED 790");
    expect(blob).not.toContain("AED 990");
    expect(blob).not.toContain("AED 3,500");
    expect(blob).toContain("about 1–2 seconds");
    const confirmedProfiles = [
      "https://www.linkedin.com/company/getsabbaq/",
      "https://www.instagram.com/getsabbaq/",
      "https://www.youtube.com/@getsabbaq",
      "https://www.tiktok.com/@getsabbaq",
      "https://www.facebook.com/getsabbaq",
    ];
    let source = files("src")
      .filter((path) => !path.endsWith("site.config.ts"))
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    for (const url of confirmedProfiles) source = source.replaceAll(url, "");
    expect(blob).not.toContain("PLACEHOLDER");
    expect(source).not.toContain("971XXXXXXXXX");
    expect(source).not.toContain("CALENDAR-PLACEHOLDER");
    expect(source).not.toContain("PLACEHOLDER");
    expect(source).not.toContain("getsabbaq.com");
  });
});
