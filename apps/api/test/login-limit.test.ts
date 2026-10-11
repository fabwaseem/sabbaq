import { HttpException, UnauthorizedException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { DeskController } from "../src/modules/desk/desk.controller";
import type { DeskService } from "../src/modules/desk/desk.service";
import { LOGIN_CAPTCHA_AFTER, LoginRateLimiter, clientIp, loginNeedsCaptcha } from "../src/modules/auth/login-limit";
import { MemoryFixedWindowStore } from "../src/modules/common/rate-limit";
import { SignupAbuse } from "../src/modules/auth/signup-abuse";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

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
    expect(clientIp("203.0.113.5", "127.0.0.1", " 198.51.100.9 ")).toBe("198.51.100.9");
    expect(clientIp(undefined, "127.0.0.1")).toBe("127.0.0.1");
  });

  it("sends Retry-After and keeps the count when a new limiter shares the store", async () => {
    const store = new MemoryFixedWindowStore();
    let now = 10_000;
    const options = { windowMs: 60_000, ipMax: 1, emailMax: 5 };
    const headers: Record<string, string> = {};
    const res = { setHeader: (name: string, value: string) => { headers[name] = value; } };
    const first = new DeskController(
      { loginUser: async () => null } as unknown as DeskService,
      {} as WhatsAppService,
      undefined,
      new LoginRateLimiter(options, () => now, store),
    );
    await expect(first.login({ email: "a@b.co", password: "x" }, "203.0.113.9")).rejects.toBeInstanceOf(UnauthorizedException);

    const second = new DeskController(
      { loginUser: async () => null } as unknown as DeskService,
      {} as WhatsAppService,
      undefined,
      new LoginRateLimiter(options, () => now, store),
    );
    await expect(second.login({ email: "a@b.co", password: "x" }, "203.0.113.9", undefined, res as never)).rejects.toMatchObject({
      status: 429,
    });
    expect(Number(headers["Retry-After"])).toBeGreaterThan(0);

    now += 60_000;
    await expect(second.login({ email: "a@b.co", password: "x" }, "203.0.113.9")).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("asks for Turnstile only after repeated failures, and sends CF-Connecting-IP as remoteip", async () => {
    expect(LOGIN_CAPTCHA_AFTER).toBe(3);
    expect(loginNeedsCaptcha({ ip: 2, email: 0 })).toBe(false);
    expect(loginNeedsCaptcha({ ip: 0, email: 3 })).toBe(true);
    const sent: string[] = [];
    const abuse = new SignupAbuse({
      secret: "s",
      hostnames: ["app.getsabbaq.com"],
      fetch: async (_url, init) => {
        const body = new URLSearchParams(String(init.body));
        sent.push(`${body.get("remoteip")}:${body.get("response")}`);
        const token = body.get("response");
        return {
          ok: true,
          json: async () =>
            token === "human"
              ? { success: true, action: "login", hostname: "app.getsabbaq.com" }
              : { success: false, action: "login", hostname: "app.getsabbaq.com" },
        };
      },
    });
    const calls: string[] = [];
    const controller = new DeskController(
      {
        loginUser: async (email: string, password: string) => {
          calls.push(`${email}:${password}`);
          return password === "right" ? { workspaceId: "ws", role: "owner", email, superadmin: false, sessionVersion: 0 } : null;
        },
      } as unknown as DeskService,
      {} as WhatsAppService,
      undefined,
      new LoginRateLimiter({ windowMs: 60_000, ipMax: 30, emailMax: 8 }),
      undefined,
      undefined,
      undefined,
      undefined,
      abuse,
    );
    const req = { header: () => "198.51.100.20", ip: "10.0.0.1" };
    for (let i = 0; i < LOGIN_CAPTCHA_AFTER - 1; i++) {
      await expect(controller.login({ email: "a@b.co", password: "nope" }, "203.0.113.1", req as never)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    }
    expect(sent).toEqual([]);
    const crossed = await controller.login({ email: "a@b.co", password: "nope" }, "203.0.113.1", req as never).catch((error: unknown) => error);
    expect(crossed).toBeInstanceOf(UnauthorizedException);
    expect((crossed as UnauthorizedException).getResponse()).toMatchObject({ captchaRequired: true });
    expect(calls).toHaveLength(LOGIN_CAPTCHA_AFTER);

    const blocked = await controller.login({ email: "a@b.co", password: "right" }, undefined, req as never).catch((error: unknown) => error);
    expect((blocked as UnauthorizedException).getResponse()).toMatchObject({ code: "captcha_required" });
    expect(calls).toHaveLength(LOGIN_CAPTCHA_AFTER);

    const wrong = await controller.login({ email: "a@b.co", password: "still-wrong", turnstileToken: "bot" }, undefined, req as never).catch(
      (error: unknown) => error,
    );
    expect((wrong as UnauthorizedException).getResponse()).toMatchObject({ code: "captcha_required" });
    expect(sent.at(-1)).toBe("198.51.100.20:bot");

    await expect(
      controller.login({ email: "a@b.co", password: "right", turnstileToken: "human" }, undefined, req as never),
    ).resolves.toMatchObject({ email: "a@b.co" });
    expect(sent.at(-1)).toBe("198.51.100.20:human");
    expect(calls.at(-1)).toBe("a@b.co:right");
  });
});
