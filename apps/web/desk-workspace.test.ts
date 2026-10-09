import assert from "node:assert/strict";
import test from "node:test";
import {
  decideDeskProxy,
  deskFailureAction,
  holdDeskPage,
  isDocumentNavigation,
  isWorkspaceRequiredBody,
  missingProductWorkspace,
} from "./src/lib/desk-workspace.ts";

const nest = JSON.stringify({ message: "Workspace required", error: "Unauthorized", statusCode: 401 });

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
  assert.equal(holdDeskPage({ product: true, pathname: "/admin", session, sessionPending: false }), false);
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
  assert.deepEqual(navigated, { kind: "redirect", location: "/admin", status: 303 });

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

  assert.deepEqual(deskFailureAction(nest, "/"), { redirect: true, message: "Workspace required" });
  assert.deepEqual(deskFailureAction(JSON.stringify({ error: "Workspace required" }), "/leads/1"), {
    redirect: true,
    message: "Workspace required",
  });
  assert.deepEqual(deskFailureAction(nest, "/admin"), { redirect: false, message: "Workspace required" });
  assert.deepEqual(deskFailureAction(JSON.stringify({ message: "Not allowed" }), "/"), { redirect: false, message: null });
});
