import { afterEach, describe, expect, it } from "vitest";
import { adminRequestHeaders, apiOrigin, consoleFailure, demoAdminKey, demoApiOrigin, fieldMessages, listDemoDesk, listWorkspaces, productAdminKey, productApiOrigin } from "../src/lib/api";

const previousUrl = process.env.API_URL;
const previousKey = process.env.ADMIN_API_KEY;

afterEach(() => {
  if (previousUrl === undefined) delete process.env.API_URL;
  else process.env.API_URL = previousUrl;
  if (previousKey === undefined) delete process.env.ADMIN_API_KEY;
  else process.env.ADMIN_API_KEY = previousKey;
});

describe("admin api client", () => {
  it("uses the origin only and sends the key without browser headers", () => {
    process.env.API_URL = "http://api.internal:3001/v1";
    expect(apiOrigin()).toBe("http://api.internal:3001");
    const headers = adminRequestHeaders("k".repeat(32), "waseem@example.com");
    expect(Object.keys(headers).sort()).toEqual(["accept", "authorization", "x-admin-actor"]);
    expect(headers.authorization).toBe(`Bearer ${"k".repeat(32)}`);
    expect(headers["x-admin-actor"]).toBe("waseem@example.com");
    expect(JSON.stringify(headers).toLowerCase()).not.toContain("origin");
    expect(JSON.stringify(headers).toLowerCase()).not.toContain("cookie");
  });

  it("forwards only a literal operator ip", () => {
    expect(adminRequestHeaders("k".repeat(32), "w@example.com", "203.0.113.9")["x-admin-client-ip"]).toBe("203.0.113.9");
    expect(adminRequestHeaders("k".repeat(32), "w@example.com", "2001:db8::1")["x-admin-client-ip"]).toBe("2001:db8::1");
    expect(adminRequestHeaders("k".repeat(32), "w@example.com", "1.2.3.4, 5.6.7.8")["x-admin-client-ip"]).toBeUndefined();
    expect(adminRequestHeaders("k".repeat(32), "w@example.com")["x-admin-client-ip"]).toBeUndefined();
  });

  it("maps console errors to operator-readable messages", () => {
    expect(fieldMessages({ slug: "too_long", ownerEmail: "taken", weird: "x" })).toEqual({
      slug: "Slug is too long",
      ownerEmail: "That email already has a login",
      weird: "Check this field",
    });
    const field = consoleFailure(400, { ok: false, errors: { slug: "required" } });
    expect(field.message).toBe("Enter a slug");
    expect(field.fields).toEqual({ slug: "Enter a slug" });
    expect(consoleFailure(409, { message: "That slug is already taken" }).message).toBe("That slug is already taken");
    expect(consoleFailure(401, {}).message).toBe("Admin API key was rejected");
    expect(consoleFailure(400, { message: "That email already has a login" }).message).toBe("That email already has a login");
    expect(consoleFailure(500, { message: "internal detail" }).message).toBe("The API could not complete that");
  });

  it("refuses a credential in the api url and a short key", () => {
    process.env.API_URL = "http://user:secret@api.internal:3001";
    expect(() => apiOrigin()).toThrow(/credentials/);
    process.env.API_URL = "ftp://api.internal";
    expect(() => apiOrigin()).toThrow(/invalid/);
    delete process.env.API_URL;
    expect(() => apiOrigin()).toThrow(/not set/);
  });

  it("sends the demo desk to API_URL and the console to the product API", async () => {
    process.env.API_URL = "http://demo.internal:3001";
    process.env.ADMIN_API_KEY = "d".repeat(32);
    process.env.PRODUCT_API_URL = "http://product.internal:3001/v1";
    process.env.PRODUCT_ADMIN_API_KEY = "p".repeat(32);
    expect(demoApiOrigin()).toBe("http://demo.internal:3001");
    expect(productApiOrigin()).toBe("http://product.internal:3001");
    expect(demoAdminKey()).toBe("d".repeat(32));
    expect(productAdminKey()).toBe("p".repeat(32));
    const calls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      calls.push(`${new Headers(init?.headers).get("authorization")} ${String(input)}`);
      return new Response(JSON.stringify({ workspaces: [], items: [], page: 1, pageSize: 20, total: 0, newCount: 0 }), { status: 200 });
    }) as typeof fetch;
    try {
      await listWorkspaces({ email: "ops@example.com" });
      await listDemoDesk({});
    } finally {
      globalThis.fetch = original;
      delete process.env.PRODUCT_API_URL;
      delete process.env.PRODUCT_ADMIN_API_KEY;
    }
    expect(calls[0]).toContain(`Bearer ${"p".repeat(32)} http://product.internal:3001/v1/admin/console/workspaces`);
    expect(calls[1]).toContain(`Bearer ${"d".repeat(32)} http://demo.internal:3001/v1/admin/demo-desk`);
  });
});
