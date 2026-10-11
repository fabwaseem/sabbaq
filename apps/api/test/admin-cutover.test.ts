import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";

describe("admin cutover", () => {
  it("drops the old console and demo desk routes and leaves me on the session guard", () => {
    const moduleSource = [
      readFileSync(new URL("../src/app.module.ts", import.meta.url), "utf8"),
      readFileSync(new URL("../src/modules/admin/admin.module.ts", import.meta.url), "utf8"),
      readFileSync(new URL("../src/modules/demo/demo.module.ts", import.meta.url), "utf8"),
    ].join("\n");
    expect(moduleSource).not.toContain("AdminDemoDeskController");
    expect(moduleSource).not.toContain("AdminConsoleController");
    const me = readFileSync(new URL("../src/modules/admin/admin-me.controller.ts", import.meta.url), "utf8");
    expect(me).not.toContain("AdminApiKeyGuard");
    expect(me).toContain("AdminSessionGuard");
  });
});
