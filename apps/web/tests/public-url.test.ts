import assert from "node:assert/strict";
import test from "node:test";
import { publicOrigin, publicUrl } from "../src/lib/public-url.ts";

function req(url: string, headers: Record<string, string> = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { url, headers: { get: (name: string) => lower[name.toLowerCase()] ?? null } };
}

test("redirects use APP_ORIGIN, never the container's localhost address", () => {
  const behindProxy = req("http://localhost:3000/auth/google/callback?code=x", { "x-forwarded-proto": "https" });
  assert.equal(publicUrl("/login?error=google_failed", behindProxy, { APP_ORIGIN: "https://app.getsabbaq.com/" }).toString(), "https://app.getsabbaq.com/login?error=google_failed");
  assert.equal(publicOrigin(behindProxy, { APP_ORIGIN: "https://app.getsabbaq.com" }), "https://app.getsabbaq.com");
});

test("without APP_ORIGIN the forwarded host and proto are used, then request.url", () => {
  const forwarded = req("http://localhost:3000/enter", { "x-forwarded-host": "app.getsabbaq.com", "x-forwarded-proto": "https" });
  assert.equal(publicUrl("/login", forwarded, {}).toString(), "https://app.getsabbaq.com/login");
  assert.equal(publicUrl("/login", req("http://127.0.0.1:3000/enter"), {}).toString(), "http://127.0.0.1:3000/login");
  const junk = req("http://localhost:3000/enter", { "x-forwarded-host": "evil.com/x", "x-forwarded-proto": "https" });
  assert.equal(publicOrigin(junk, {}), "http://localhost:3000");
  assert.equal(publicOrigin(req("http://localhost:3000/"), { APP_ORIGIN: "javascript:alert(1)" }), "http://localhost:3000");
});

test("only app-relative paths are redirect targets", () => {
  const env = { APP_ORIGIN: "https://app.getsabbaq.com" };
  const r = req("http://localhost:3000/");
  assert.equal(publicUrl("//evil.com/x", r, env).toString(), "https://app.getsabbaq.com/");
  assert.equal(publicUrl("https://evil.com", r, env).toString(), "https://app.getsabbaq.com/");
  assert.equal(publicUrl("/\\evil.com", r, env).toString(), "https://app.getsabbaq.com/");
  assert.equal(publicUrl("/welcome", r, env).toString(), "https://app.getsabbaq.com/welcome");
});
