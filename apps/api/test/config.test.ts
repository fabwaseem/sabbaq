import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/modules/common/config";

const previousSecret = process.env.SESSION_SECRET;
const previousEnv = process.env.NODE_ENV;

afterEach(() => {
  if (previousSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = previousSecret;
  if (previousEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousEnv;
});

describe("API config", () => {
  it("boots in production without SESSION_SECRET", () => {
    delete process.env.SESSION_SECRET;
    process.env.NODE_ENV = "production";
    expect(loadConfig().port).toBeGreaterThan(0);
  });
});
