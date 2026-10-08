import { afterEach, describe, expect, it } from "vitest";
import { adminRequestHeaders, apiOrigin } from "../src/lib/api";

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

  it("refuses a credential in the api url and a short key", () => {
    process.env.API_URL = "http://user:secret@api.internal:3001";
    expect(() => apiOrigin()).toThrow(/credentials/);
    process.env.API_URL = "ftp://api.internal";
    expect(() => apiOrigin()).toThrow(/invalid/);
    delete process.env.API_URL;
    expect(() => apiOrigin()).toThrow(/not set/);
  });
});
