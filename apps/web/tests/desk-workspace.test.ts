import assert from "node:assert/strict";
import test from "node:test";
import {
  answeredKpi,
  conversationMiddle,
  decideDeskProxy,
  deskFailureAction,
  holdDeskPage,
  isDocumentNavigation,
  isWorkspaceRequiredBody,
  missingProductWorkspace,
} from "../src/lib/desk-workspace.ts";

const nest = JSON.stringify({ message: "Workspace required", error: "Unauthorized", statusCode: 401 });

test("zero leads in both periods show an em dash and no answered delta", () => {
  assert.deepEqual(answeredKpi(null), { value: "—", unit: false, delta: null });
  assert.deepEqual(answeredKpi({ leads: 0, answeredPct: 0, beforeUnansweredPct: 0 }), { value: "—", unit: false, delta: null });
  assert.deepEqual(answeredKpi({ leads: 0, answeredPct: 0, beforeUnansweredPct: null }), { value: "—", unit: false, delta: null });
  assert.deepEqual(answeredKpi({ leads: 4, answeredPct: 75, beforeUnansweredPct: 19 }), { value: 75, unit: true, delta: -6 });
  assert.deepEqual(answeredKpi({ leads: 4, answeredPct: 80, beforeUnansweredPct: null }), { value: 80, unit: true, delta: null });
});

test("zero leads leave the middle column empty instead of on the skeleton", () => {
  assert.equal(conversationMiddle(null, undefined), "open");
  assert.equal(conversationMiddle(0, undefined), "empty");
  assert.equal(conversationMiddle(0, null), "empty");
  assert.equal(conversationMiddle(0, "lead-1"), "open");
  assert.equal(conversationMiddle(3, undefined), "open");
});

test("a blank superadmin workspace is the only session that parks the desk", () => {
  assert.equal(missingProductWorkspace({ superadmin: true, workspaceId: "" }), true);
  assert.equal(missingProductWorkspace({ superadmin: true, workspaceId: "   " }), true);
  assert.equal(missingProductWorkspace({ superadmin: true, workspaceId: null }), true);
  assert.equal(missingProductWorkspace({ superadmin: true, workspaceId: "ws-home" }), false);
  assert.equal(missingProductWorkspace({ superadmin: false, workspaceId: "" }), false);
  assert.equal(missingProductWorkspace(null), false);
});

test("desk pages do not mount while a superadmin has no workspace", () => {
  const session = { superadmin: true, workspaceId: "" };
  assert.equal(holdDeskPage({ product: true, pathname: "/", session, sessionPending: false }), true);
  assert.equal(holdDeskPage({ product: true, pathname: "/conversations", session, sessionPending: false }), true);
  assert.equal(holdDeskPage({ product: true, pathname: "/metrics", session, sessionPending: false }), true);
  assert.equal(holdDeskPage({ product: true, pathname: "/settings", session, sessionPending: false }), true);
  assert.equal(holdDeskPage({ product: true, pathname: "/users", session, sessionPending: false }), true);
  assert.equal(holdDeskPage({ product: true, pathname: "/", session: null, sessionPending: true }), true);
  assert.equal(
    holdDeskPage({ product: true, pathname: "/", session: { superadmin: true, workspaceId: "ws-home" }, sessionPending: false }),
    false,
  );
  assert.equal(holdDeskPage({ product: false, pathname: "/", session, sessionPending: false }), false);
});

test("an upstream workspace 401 becomes a clean error, and a document navigation leaves the page", () => {
  assert.equal(isWorkspaceRequiredBody(nest), true);
  assert.equal(isWorkspaceRequiredBody(JSON.stringify({ error: "Workspace required" })), true);
  assert.equal(isWorkspaceRequiredBody(JSON.stringify({ message: "Sign in required", statusCode: 401 })), false);

  const fetched = decideDeskProxy({ status: 401, body: nest, document: false });
  assert.deepEqual(fetched, { kind: "json", status: 401, body: JSON.stringify({ error: "Workspace required" }) });

  const navigated = decideDeskProxy({ status: 401, body: nest, document: true });
  assert.deepEqual(navigated, { kind: "redirect", location: "/", status: 303 });

  const other = decideDeskProxy({
    status: 401,
    body: JSON.stringify({ message: "Sign in required", statusCode: 401 }),
    document: true,
  });
  assert.deepEqual(other, { kind: "forward" });

  const ok = decideDeskProxy({ status: 200, body: "[]", document: false });
  assert.deepEqual(ok, { kind: "forward" });

  assert.equal(isDocumentNavigation(new Headers({ "sec-fetch-dest": "document" })), true);
  assert.equal(isDocumentNavigation(new Headers({ accept: "text/html" })), true);
  assert.equal(isDocumentNavigation(new Headers({ accept: "*/*", "sec-fetch-dest": "empty" })), false);

  assert.deepEqual(deskFailureAction(nest, "/settings"), { redirect: true, message: "Workspace required" });
  assert.deepEqual(deskFailureAction(JSON.stringify({ error: "Workspace required" }), "/leads/1"), {
    redirect: true,
    message: "Workspace required",
  });
  assert.deepEqual(deskFailureAction(nest, "/"), { redirect: false, message: "Workspace required" });
  assert.deepEqual(deskFailureAction(JSON.stringify({ message: "Not allowed" }), "/"), { redirect: false, message: null });
});
