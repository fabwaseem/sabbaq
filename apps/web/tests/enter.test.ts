import assert from "node:assert/strict";
import test from "node:test";
import { IMPERSONATION_MAX_AGE_SEC, impersonationClaims, readEnterCode, secureRequest } from "../src/lib/enter.ts";
import { isOpenAppPath } from "../src/lib/open-paths.ts";
import { readSession, signSession } from "../src/lib/session.ts";

test("only a base64url code is sent to the API", () => {
  assert.equal(readEnterCode("abcDEF123_-"), "abcDEF123_-");
  assert.equal(readEnterCode("  abc  "), "abc");
  assert.equal(readEnterCode(null), null);
  assert.equal(readEnterCode(""), null);
  assert.equal(readEnterCode("a b"), null);
  assert.equal(readEnterCode("x".repeat(129)), null);
  assert.equal(isOpenAppPath("/enter"), true);
  assert.equal(isOpenAppPath("/enter/other"), false);
});

test("only a complete impersonating superadmin claim set becomes a cookie", () => {
  const good = { workspaceId: "ws-1", role: "owner", email: "w@getsabbaq.com", superadmin: true, sessionVersion: 3, impersonating: true, viewOnly: true };
  assert.deepEqual(impersonationClaims(good), good);
  assert.equal(impersonationClaims({ ...good, superadmin: false }), null);
  assert.equal(impersonationClaims({ ...good, impersonating: undefined }), null);
  assert.equal(impersonationClaims({ ...good, workspaceId: "" }), null);
  assert.equal(impersonationClaims({ ...good, email: "nope" }), null);
  assert.equal(impersonationClaims(null), null);
});

test("the cookie is secure behind an https proxy or on an https url", () => {
  assert.equal(secureRequest("http://10.0.0.1:3000/enter", "https"), true);
  assert.equal(secureRequest("https://app.getsabbaq.com/enter", null), true);
  assert.equal(secureRequest("http://127.0.0.1:3000/enter", null), false);
  assert.equal(secureRequest("https://app.getsabbaq.com/enter", "http"), false);
});

test("the impersonation session carries the flag and expires in 15 minutes", () => {
  const previousSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "web-session-secret-at-least-32-chars";
  const before = Date.now();
  const token = signSession(
    { workspaceId: "ws-1", role: "owner", email: "w@getsabbaq.com", superadmin: true, sessionVersion: 3, impersonating: true },
    IMPERSONATION_MAX_AGE_SEC,
  );
  const claims = readSession(token);
  assert.equal(claims?.impersonating, true);
  assert.ok((claims?.exp ?? 0) <= Date.now() + IMPERSONATION_MAX_AGE_SEC * 1000);
  assert.ok((claims?.exp ?? 0) >= before + IMPERSONATION_MAX_AGE_SEC * 1000);

  const forged = readSession(signSession({ workspaceId: "ws-1", role: "owner", email: "o@x.co", superadmin: false, impersonating: true }));
  assert.equal(forged?.impersonating, undefined);
  assert.equal(claims?.membershipId, undefined);

  const member = readSession(signSession({ workspaceId: "ws-1", role: "agent", email: "a@x.co", superadmin: false, membershipId: "mb_1" }));
  assert.equal(member?.membershipId, "mb_1");
  const junk = readSession(signSession({ workspaceId: "ws-1", role: "agent", email: "a@x.co", superadmin: false, membershipId: "a b" }));
  assert.equal(junk?.membershipId, undefined);
  if (previousSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = previousSecret;
});
