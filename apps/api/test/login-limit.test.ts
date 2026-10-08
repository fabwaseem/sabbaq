import { HttpException, UnauthorizedException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { DeskController } from "../src/desk.controller";
import type { DeskService } from "../src/desk.service";
import { LoginRateLimiter, clientIp } from "../src/login-limit";
import type { WhatsAppService } from "../src/whatsapp";

describe("login rate limit", () => {
  it("limits failed attempts per email and per IP, then opens the window again", async () => {
    let now = 1_000;
    const limits = new LoginRateLimiter({ windowMs: 1_000, ipMax: 5, emailMax: 2 }, () => now);
    const calls: string[] = [];
    const controller = new DeskController(
      { loginUser: async (email: string) => {
        calls.push(email);
        return null;
      } } as unknown as DeskService,
      {} as WhatsAppService,
      undefined,
      limits,
    );

    await expect(controller.login({ email: "A@Broker.example", password: "nope" }, "203.0.113.8, 10.0.0.1")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(controller.login({ email: "a@broker.example", password: "nope" }, "203.0.113.8")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(controller.login({ email: "a@broker.example", password: "nope" }, "203.0.113.8")).rejects.toBeInstanceOf(HttpException);
    try {
      await controller.login({ email: "a@broker.example", password: "nope" }, "203.0.113.8");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(429);
    }
    expect(calls).toEqual(["a@broker.example", "a@broker.example"]);

    await expect(controller.login({ email: "other@broker.example", password: "nope" }, "203.0.113.8")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    now += 1_001;
    await expect(controller.login({ email: "a@broker.example", password: "nope" }, "203.0.113.8")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("limits one address across emails", async () => {
    const limits = new LoginRateLimiter({ windowMs: 5_000, ipMax: 2, emailMax: 8 }, () => 10);
    const controller = new DeskController(
      { loginUser: async () => null } as unknown as DeskService,
      {} as WhatsAppService,
      undefined,
      limits,
    );
    await expect(controller.login({ email: "a@b.co", password: "x" }, "198.51.100.4")).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(controller.login({ email: "b@b.co", password: "x" }, "198.51.100.4")).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(controller.login({ email: "c@b.co", password: "x" }, "198.51.100.4")).rejects.toMatchObject({ status: 429 });
    await expect(controller.login({ email: "c@b.co", password: "x" }, "198.51.100.9")).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("does not count a successful sign-in", async () => {
    const limits = new LoginRateLimiter({ windowMs: 5_000, ipMax: 1, emailMax: 1 }, () => 10);
    const controller = new DeskController(
      { loginUser: async () => ({ workspaceId: "ws", role: "owner", email: "a@b.co", superadmin: false, sessionVersion: 0 }) } as unknown as DeskService,
      {} as WhatsAppService,
      undefined,
      limits,
    );
    await expect(controller.login({ email: "a@b.co", password: "right" }, "203.0.113.1")).resolves.toMatchObject({ email: "a@b.co" });
    await expect(controller.login({ email: "a@b.co", password: "right" }, "203.0.113.1")).resolves.toMatchObject({ email: "a@b.co" });
  });

  it("reads the client from the first forwarded hop", () => {
    expect(clientIp(" 203.0.113.5 , 10.0.0.4 ", "127.0.0.1")).toBe("203.0.113.5");
    expect(clientIp(undefined, "127.0.0.1")).toBe("127.0.0.1");
  });
});
