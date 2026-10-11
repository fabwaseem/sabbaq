import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return full.endsWith(".tsx") ? [full] : [];
  });
}

describe("design lock", () => {
  it("fails when a section is not wrapped in Section and Container", () => {
    const files = walk(path.resolve("src")).filter((file) => !file.endsWith(`${path.sep}ui${path.sep}primitives.tsx`));
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      const rel = path.relative(path.resolve("src"), file);
      if (/<section[\s>]/.test(text)) offenders.push(`${rel}: raw <section>`);
      if (/className="(?:wrap|[^"]*\swrap)(?:\s[^"]*)?"/.test(text) || /className=\{`wrap[\s`]/.test(text)) offenders.push(`${rel}: raw wrap width`);
    }
    expect(offenders).toEqual([]);
  });
});
