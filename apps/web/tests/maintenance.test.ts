import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { maintenanceRedirect } from "../src/lib/maintenance.ts";

test("maintenance leaves login, health, and the admin host alone", () => {
  assert.equal(maintenanceRedirect("/health", true), false);
  assert.equal(maintenanceRedirect("/api/health", true), false);
  assert.equal(maintenanceRedirect("/login", true), false);
  assert.equal(maintenanceRedirect("/inbox", true), true);
  assert.equal(maintenanceRedirect("/inbox", true, "admin.getsabbaq.com"), false);
  assert.equal(maintenanceRedirect("/inbox", false), false);
  const admin = readFileSync(new URL("../../admin/src/proxy.ts", import.meta.url), "utf8");
  assert.equal(admin.includes("maintenance"), false);
});
