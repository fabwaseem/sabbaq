import { UnauthorizedException } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { DeskGuard } from "../src/desk.guard";

function context(path: string, url = path, key?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        path,
        url,
        header: (name: string) => (name === "x-desk-key" ? key : undefined),
      }),
    }),
  } as unknown as ExecutionContext;
}

describe("DeskGuard", () => {
  const guard = new DeskGuard();
  const key = loadConfig().internalKey;

  it.each(["/health", "/v1/health", "/v1/health/", "/health/"])("allows %s without a desk key", (path) => {
    expect(guard.canActivate(context(path))).toBe(true);
  });

  it("allows a health URL that still has a query string", () => {
    expect(guard.canActivate(context("", "/v1/health?ready=1"))).toBe(true);
  });

  it.each(["/v1/health/extra", "/v1/brokerage-health", "/health-check", "/v1/healthz"])(
    "rejects %s without a desk key",
    (path) => {
      expect(() => guard.canActivate(context(path))).toThrow(UnauthorizedException);
    },
  );

  it("keeps the WhatsApp webhook public and still requires the key elsewhere", () => {
    expect(guard.canActivate(context("/v1/webhooks/whatsapp"))).toBe(true);
    expect(guard.canActivate(context("/v1/webhooks/whatsapp/north"))).toBe(true);
    expect(guard.canActivate(context("/webhooks/whatsapp"))).toBe(true);
    expect(() => guard.canActivate(context("/v1/settings"))).toThrow(UnauthorizedException);
    expect(guard.canActivate(context("/v1/settings", "/v1/settings", key))).toBe(true);
    expect(() => guard.canActivate(context("/v1/settings", "/v1/settings", "nope"))).toThrow(UnauthorizedException);
  });
});
