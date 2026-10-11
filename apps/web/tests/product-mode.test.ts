import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { isOpenAppPath } from "../src/lib/open-paths.ts";
import { passwordOk, readSession, signSession } from "../src/lib/session.ts";

const previousMode = process.env.PRODUCT_MODE;
const previousPassword = process.env.DEMO_PASSWORD;

afterEach(() => {
  restore("PRODUCT_MODE", previousMode);
  restore("DEMO_PASSWORD", previousPassword);
});

test("shared demo password works only while PRODUCT_MODE is off", () => {
  delete process.env.PRODUCT_MODE;
  delete process.env.DEMO_PASSWORD;
  assert.equal(passwordOk("demo"), true);
  assert.equal(passwordOk("nope"), false);

  process.env.DEMO_PASSWORD = "desk";
  assert.equal(passwordOk("desk"), true);
  assert.equal(passwordOk("demo"), false);

  process.env.PRODUCT_MODE = "1";
  assert.equal(passwordOk("desk"), false);
  assert.equal(passwordOk("demo"), false);
});

test("product sessions round-trip and invite pages stay public", () => {
  const previousSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "web-session-secret-at-least-32-chars";
  const token = signSession({
    workspaceId: "",
    role: "owner",
    email: "root@example.com",
    superadmin: true,
    sessionVersion: 2,
  });
  const claims = readSession(token);
  assert.equal(claims?.superadmin, true);
  assert.equal(claims?.workspaceId, "");
  assert.equal(claims?.sessionVersion, 2);
  assert.equal(typeof claims?.sid, "string");
  assert.ok(claims?.sid);
  const reused = signSession({
    workspaceId: "",
    role: "owner",
    email: "root@example.com",
    superadmin: true,
    sessionVersion: 2,
    sid: claims?.sid,
  });
  assert.equal(readSession(reused)?.sid, claims?.sid);
  const legacy = signSession({
    workspaceId: "ws-1",
    role: "owner",
    email: "owner@example.com",
    superadmin: false,
    sid: null,
  });
  assert.equal(readSession(legacy)?.sid, undefined);
  assert.equal(readSession(legacy)?.email, "owner@example.com");
  assert.equal(isOpenAppPath("/invite/abc"), true);
  assert.equal(isOpenAppPath("/reset/abc"), true);
  assert.equal(isOpenAppPath("/forgot"), true);
  assert.equal(isOpenAppPath("/api/accept-invite"), true);
  assert.equal(isOpenAppPath("/settings"), false);
  if (previousSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = previousSecret;
});

function restore(name: "PRODUCT_MODE" | "DEMO_PASSWORD", value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
