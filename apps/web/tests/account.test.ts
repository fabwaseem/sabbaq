import assert from "node:assert/strict";
import test from "node:test";
import { authErrorCode, landingFor, legalLinks, localeParam, memberClaims, roleLabelKey, slugPreview } from "../src/lib/account.ts";
import { googleConsentUrl, googleEnabled, googleErrorPath, googleStateBlob, loginErrorCode } from "../src/lib/google.ts";
import { isOpenAppPath, workspaceLessAllows } from "../src/lib/open-paths.ts";
import { readSession, signSession } from "../src/lib/session.ts";
import { verifyPath } from "../src/lib/signup-memory.ts";

const good = { workspaceId: "", role: "owner", email: "new@broker.ae", superadmin: false, sessionVersion: 1, membershipId: null };

test("only a non-superadmin claim set from verify or create becomes a cookie", () => {
  assert.deepEqual(memberClaims(good), { workspaceId: "", role: "owner", email: "new@broker.ae", superadmin: false, sessionVersion: 1 });
  assert.equal(memberClaims({ ...good, membershipId: "mb_1" })?.membershipId, "mb_1");
  assert.equal(memberClaims({ ...good, superadmin: true }), null);
  assert.equal(memberClaims({ ...good, superadmin: undefined }), null);
  assert.equal(memberClaims({ ...good, email: "nope" }), null);
  assert.equal(memberClaims({ ...good, sessionVersion: "1" }), null);
  assert.equal(memberClaims({ ...good, workspaceId: 3 }), null);
  assert.equal(memberClaims(null), null);
  assert.equal(memberClaims([good]), null);
});

test("a session with no workspace lands on create-workspace", () => {
  assert.equal(landingFor({ workspaceId: "" }), "/welcome");
  assert.equal(landingFor({ workspaceId: "  " }), "/welcome");
  assert.equal(landingFor({ workspaceId: "ws-1" }), "/");
});

test("a signed session with no workspace still parses, so signup can reach /welcome", () => {
  const previous = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "web-session-secret-at-least-32-chars";
  const claims = readSession(signSession({ workspaceId: "", role: "owner", email: "new@broker.ae", superadmin: false }));
  assert.equal(claims?.workspaceId, "");
  assert.equal(claims?.superadmin, false);
  if (previous === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = previous;
});

test("API failures become stable codes, not English text", () => {
  assert.equal(authErrorCode(429, {}), "rate_limited");
  assert.equal(authErrorCode(400, { code: "weak_password", message: "Use 8 to 200 characters" }), "weak_password");
  assert.equal(authErrorCode(409, { code: "slug_taken" }), "slug_taken");
  assert.equal(authErrorCode(400, { code: "something_new" }), "generic");
  assert.equal(authErrorCode(500, null), "generic");
});

test("stored roles read as Owner, Admin, Agent; unknown roles read as the least access", () => {
  assert.equal(roleLabelKey("owner"), "roleOwner");
  assert.equal(roleLabelKey("manager"), "roleAdmin");
  assert.equal(roleLabelKey("agent"), "roleAgent");
  assert.equal(roleLabelKey("viewer"), "roleAgent");
  assert.equal(roleLabelKey(undefined), "roleAgent");
  assert.equal(roleLabelKey("owner", true), "roleSuperadmin");
});

test("the slug preview matches the API rule", () => {
  assert.equal(slugPreview("  Palm  Homes!! "), "palm-homes");
  assert.equal(slugPreview("--North---Star--"), "north-star");
  assert.equal(slugPreview("عقارات"), "");
  assert.equal(slugPreview(`${"a".repeat(47)}-b`).length <= 48, true);
  assert.equal(slugPreview(`${"a".repeat(47)}-bbb`).endsWith("-"), false);
});

test("signup pages are open, create-workspace is not", () => {
  for (const path of [
    "/signup",
    "/signup/check-email",
    "/verify/abc",
    "/magic",
    "/magic/abc",
    "/api/signup",
    "/api/verify",
    "/api/verify-resend",
    "/api/magic",
    "/api/magic-accept",
  ]) {
    assert.equal(isOpenAppPath(path), true, path);
  }
  for (const path of ["/welcome", "/api/workspaces", "/signupx", "/verifyx", "/"]) {
    assert.equal(isOpenAppPath(path), false, path);
  }
  assert.equal(workspaceLessAllows("/welcome"), true);
  assert.equal(workspaceLessAllows("/api/workspaces"), true);
  assert.equal(workspaceLessAllows("/"), false);
  assert.equal(workspaceLessAllows("/settings"), false);
});

test("the dev verify link is reduced to a local path", () => {
  assert.equal(verifyPath("http://127.0.0.1:3000/verify/abc_DEF-1"), "/verify/abc_DEF-1");
  assert.equal(verifyPath("https://evil.example/verify/abc"), "/verify/abc");
  assert.equal(verifyPath("javascript:alert(1)"), null);
  assert.equal(verifyPath("/verify/a b"), null);
  assert.equal(verifyPath("/verify/abc?next=//evil"), null);
});

test("locale query and legal links", () => {
  assert.equal(localeParam("ar"), "ar");
  assert.equal(localeParam("fr"), null);
  assert.equal(localeParam(null), null);
  assert.deepEqual(legalLinks("ar", {}), {
    terms: "https://getsabbaq.com/ar/terms",
    privacy: "https://getsabbaq.com/ar/privacy",
    dpa: "https://getsabbaq.com/ar/dpa",
  });
  assert.equal(legalLinks("en", { NEXT_PUBLIC_DPA_URL: "https://getsabbaq.com/en/dpa" }).dpa, "https://getsabbaq.com/en/dpa");
  assert.equal(legalLinks("en", {}).privacy, "https://getsabbaq.com/en/privacy");
});

test("google button needs product mode and a client id; callback paths stay on the login page", () => {
  assert.equal(googleEnabled({ PRODUCT_MODE: "1", GOOGLE_CLIENT_ID: "id" }), true);
  assert.equal(googleEnabled({ PRODUCT_MODE: "1", GOOGLE_CLIENT_ID: " " }), false);
  assert.equal(googleEnabled({ GOOGLE_CLIENT_ID: "id" }), false);
  assert.equal(googleConsentUrl("https://accounts.google.com/o/oauth2/v2/auth?x=1"), "https://accounts.google.com/o/oauth2/v2/auth?x=1");
  assert.equal(googleConsentUrl("https://accounts.google.com.evil.example/o"), null);
  assert.equal(googleConsentUrl("http://accounts.google.com/o"), null);
  assert.equal(googleConsentUrl("javascript:alert(1)"), null);
  assert.equal(googleStateBlob("g1.a.b"), "g1.a.b");
  assert.equal(googleStateBlob("v1.a.b"), null);
  assert.equal(googleErrorPath(400, { code: "email_unverified" }), "/login?error=email_unverified");
  assert.equal(googleErrorPath(400, { code: "invalid_token" }), "/login?error=invalid_token");
  assert.equal(googleErrorPath(400, { code: "invalid_slug" }), "/login?error=google_failed");
  assert.equal(googleErrorPath(400, { code: "google_password" }), "/login?error=google_password");
  assert.equal(googleErrorPath(429, {}), "/login?error=rate_limited");
  assert.equal(googleErrorPath(503, { code: "signup_unavailable" }), "/signup");
  assert.equal(googleErrorPath(400, { code: "terms_required" }), "/signup?error=terms_required");
  assert.equal(loginErrorCode("google_state"), "google_state");
  assert.equal(loginErrorCode("<script>"), null);
  assert.equal(isOpenAppPath("/auth/google"), true);
  assert.equal(isOpenAppPath("/auth/google/callback"), true);
  assert.equal(isOpenAppPath("/auth"), false);
});
