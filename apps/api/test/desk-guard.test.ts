import { UnauthorizedException } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/modules/common/config";
import { DeskGuard } from "../src/modules/desk/desk.guard";

function context(path: string, url = path, key?: string, method = "GET"): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        method,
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

  it.each(["/health", "/v1/health", "/v1/health/", "/health/", "/api/health", "/api/health/"])("allows %s without a desk key", (path) => {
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

  it("allows POST /v1/public/demo-request without a desk key", () => {
    expect(guard.canActivate(context("/v1/public/demo-request", "/v1/public/demo-request", undefined, "POST"))).toBe(true);
    expect(guard.canActivate(context("", "/v1/public/demo-request?ref=1", undefined, "POST"))).toBe(true);
    expect(guard.canActivate(context("/public/demo-request", "/public/demo-request", undefined, "POST"))).toBe(true);
  });

  it("rejects GET on the demo-request path and every near miss", () => {
    expect(() => guard.canActivate(context("/v1/public/demo-request", "/v1/public/demo-request", undefined, "GET"))).toThrow(
      UnauthorizedException,
    );
    expect(() => guard.canActivate(context("/v1/public/demo-request/x", "/v1/public/demo-request/x", undefined, "POST"))).toThrow(
      UnauthorizedException,
    );
    expect(() => guard.canActivate(context("/v1/public/demo-requestx", "/v1/public/demo-requestx", undefined, "POST"))).toThrow(
      UnauthorizedException,
    );
    expect(() =>
      guard.canActivate(context("/v1/leads", "/v1/leads?x=/v1/public/demo-request", undefined, "POST")),
    ).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(context("/v1/admin/demo-requests", "/v1/admin/demo-requests", undefined, "GET"))).toThrow(
      UnauthorizedException,
    );
  });

  it("allows GET /v1/public/signup-status without a desk key", () => {
    expect(guard.canActivate(context("/v1/public/signup-status", "/v1/public/signup-status", undefined, "GET"))).toBe(true);
    expect(guard.canActivate(context("", "/v1/public/signup-status?x=1", undefined, "GET"))).toBe(true);
    expect(guard.canActivate(context("/public/signup-status", "/public/signup-status", undefined, "GET"))).toBe(true);
    expect(() => guard.canActivate(context("/v1/public/signup-status", "/v1/public/signup-status", undefined, "POST"))).toThrow(
      UnauthorizedException,
    );
    expect(() => guard.canActivate(context("/v1/public/signup-status/extra", "", undefined, "GET"))).toThrow(UnauthorizedException);
  });

  it("lets the demo desk through without a desk key and still locks near misses", () => {
    expect(guard.canActivate(context("/v1/admin/demo-desk", "/v1/admin/demo-desk", undefined, "GET"))).toBe(true);
    expect(guard.canActivate(context("/admin/demo-desk", "/admin/demo-desk", undefined, "GET"))).toBe(true);
    expect(guard.canActivate(context("/v1/admin/demo-desk/clh0demo0000000000000001", "", undefined, "PATCH"))).toBe(true);
    expect(() => guard.canActivate(context("/v1/admin/demo-desk-extra", "", undefined, "GET"))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(context("/v1/admin/demo-desk/a/b", "", undefined, "GET"))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(context("/v1/admin/demo-desk/../settings", "", undefined, "GET"))).toThrow(
      UnauthorizedException,
    );
  });

  it("keeps the WhatsApp webhook public and still requires the key elsewhere", () => {
    expect(guard.canActivate(context("/v1/webhooks/whatsapp"))).toBe(true);
    expect(guard.canActivate(context("/v1/webhooks/whatsapp/north"))).toBe(true);
    expect(guard.canActivate(context("/webhooks/whatsapp"))).toBe(true);
    expect(() => guard.canActivate(context("/v1/settings"))).toThrow(UnauthorizedException);
    expect(guard.canActivate(context("/v1/settings", "/v1/settings", key))).toBe(true);
    expect(() => guard.canActivate(context("/v1/settings", "/v1/settings", "nope"))).toThrow(UnauthorizedException);
  });
});
