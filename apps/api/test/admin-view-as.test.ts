import { ForbiddenException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { authorizeProductRequest, type SessionUser } from "../src/modules/auth/product-auth";
import { signDeskSession } from "../src/modules/auth/signed-session";

const secret = "product-session-secret-32-characters";
const previous = process.env.PRODUCT_MODE;

afterEach(() => {
  if (previous === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previous;
});

const root: SessionUser = {
  id: "user-root",
  email: "root@sabbaq.example",
  role: "owner",
  superadmin: true,
  sessionVersion: 4,
  workspaceId: "ws-1",
};

function request(method: string, path: string, token: string) {
  return { method, path, headers: { "x-desk-session": token }, header: (name: string) => (name === "x-desk-session" ? token : undefined) };
}

describe("read-only view-as", () => {
  it("allows the inbox and exit, and blocks approve", async () => {
    process.env.PRODUCT_MODE = "1";
    const token = signDeskSession(
      { workspaceId: "ws-1", role: "owner", email: root.email, superadmin: true, sessionVersion: 4, impersonating: true },
      secret,
      5_000_000,
    );
    const loadUser = async () => root;
    await authorizeProductRequest(request("GET", "/v1/conversations", token), { secret, loadUser, now: 1 });
    await authorizeProductRequest(request("POST", "/v1/auth/impersonate/exit", token), { secret, loadUser, now: 1 });
    await expect(authorizeProductRequest(request("POST", "/v1/conversations/c1/approve", token), { secret, loadUser, now: 1 })).rejects.toMatchObject({
      response: { error: "view_only" },
    });
    await expect(authorizeProductRequest(request("POST", "/v1/conversations/c1/approve", token), { secret, loadUser, now: 1 })).rejects.toBeInstanceOf(ForbiddenException);
  });
});
