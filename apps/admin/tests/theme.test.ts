import { describe, expect, it } from "vitest";
import { ADMIN_THEMES, parseAdminTheme } from "../src/lib/theme";

describe("admin theme cookie", () => {
  it("keeps the cookie value to light or dark", () => {
    expect(parseAdminTheme("light")).toBe("light");
    expect(parseAdminTheme("dark")).toBe("dark");
    for (const value of ["blue", "LIGHT", "", " dark", null, undefined]) {
      const parsed = parseAdminTheme(value);
      expect(ADMIN_THEMES).toContain(parsed);
      expect(parsed).toBe("dark");
    }
  });
});
