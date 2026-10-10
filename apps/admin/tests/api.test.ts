import { afterEach, describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { adminRequestHeaders, consoleFailure, fieldMessages, productAdminKey, productApiOrigin } from "../src/lib/api";

const previousUrl = process.env.API_URL;
const previousKey = process.env.ADMIN_API_KEY;
const previousProduct = process.env.PRODUCT_API_URL;

afterEach(() => {
  if (previousUrl === undefined) delete process.env.API_URL;
  else process.env.API_URL = previousUrl;
  if (previousKey === undefined) delete process.env.ADMIN_API_KEY;
  else process.env.ADMIN_API_KEY = previousKey;
  if (previousProduct === undefined) delete process.env.PRODUCT_API_URL;
  else process.env.PRODUCT_API_URL = previousProduct;
});

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (name.endsWith(".ts") || name.endsWith(".tsx")) out.push(readFileSync(path, "utf8"));
  }
  return out;
}

describe("admin api client", () => {
  it("uses the origin only and sends the key without browser headers", () => {
    process.env.API_URL = "http://api.internal:3001/v1";
    expect(productApiOrigin()).toBe("http://api.internal:3001");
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
    expect(() => productApiOrigin()).toThrow(/credentials/);
    process.env.API_URL = "ftp://api.internal";
    expect(() => productApiOrigin()).toThrow(/invalid/);
    delete process.env.API_URL;
    delete process.env.PRODUCT_API_URL;
    expect(() => productApiOrigin()).toThrow(/not set/);
    process.env.ADMIN_API_KEY = "short";
    expect(() => productAdminKey()).toThrow(/not set/);
  });

  it("does not read the retired demo or product key names", () => {
    const text = sources(join(__dirname, "../src")).join("\n");
    expect(text).not.toContain("DEMO_API_URL");
    expect(text).not.toContain("DEMO_ADMIN_API_KEY");
    expect(text).not.toContain("PRODUCT_ADMIN_API_KEY");
    process.env.API_URL = "http://api.internal:3001";
    process.env.ADMIN_API_KEY = "k".repeat(32);
    expect(productAdminKey()).toBe("k".repeat(32));
    expect(productApiOrigin()).toBe("http://api.internal:3001");
  });
});
