import { createServer } from "node:http";
import { Module, RequestMethod } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProbeController } from "../src/modules/common/probe.controller";
import {
  isDraining,
  markDraining,
  resetShutdownState,
  shutdownDrainMs,
  waitForDrain,
} from "../src/modules/common/drain-flag";
import { ShutdownCoordinator, configureHttpTimeouts, installDrainHeaders } from "../src/modules/common/shutdown";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { WebhookJobs } from "../src/modules/whatsapp/webhook-jobs";

afterEach(() => {
  resetShutdownState();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("shutdown drain", () => {
  it("defaults to 9s and ignores a bad override", () => {
    expect(shutdownDrainMs({})).toBe(9_000);
    expect(shutdownDrainMs({ SHUTDOWN_DRAIN_MS: "1500" })).toBe(1_500);
    expect(shutdownDrainMs({ SHUTDOWN_DRAIN_MS: "nope" })).toBe(9_000);
    expect(shutdownDrainMs({ SHUTDOWN_DRAIN_MS: "-1" })).toBe(9_000);
  });

  it("waits out the drain and flips the probe to 503", async () => {
    vi.stubEnv("SHUTDOWN_DRAIN_MS", "40");
    const started = Date.now();
    const pending = waitForDrain();
    expect(isDraining()).toBe(true);
    await pending;
    expect(Date.now() - started).toBeGreaterThanOrEqual(30);
    const res = { statusCode: 200, status(code: number) { this.statusCode = code; return this; } };
    const body = new ProbeController().health(res as never);
    expect(res.statusCode).toBe(503);
    expect(body).toEqual({ status: "draining" });
  });

  it("stops the queue before the database pool on SIGTERM", async () => {
    vi.stubEnv("SHUTDOWN_DRAIN_MS", "0");
    const order: string[] = [];
    const jobs = { stopGracefully: async () => { order.push("queue"); } };
    const prisma = { $disconnect: async () => { order.push("db"); } };
    const coordinator = new ShutdownCoordinator(jobs as unknown as WebhookJobs, prisma as unknown as PrismaService);
    await coordinator.beforeApplicationShutdown("SIGTERM");
    await coordinator.onApplicationShutdown("SIGTERM");
    expect(order).toEqual(["queue", "db"]);
  });

  it("serves GET /api/health outside the v1 prefix", async () => {
    @Module({ controllers: [ProbeController] })
    class ProbeModule {}
    const app = await NestFactory.create(ProbeModule, { logger: false });
    app.setGlobalPrefix("v1", { exclude: [{ path: "api/health", method: RequestMethod.GET }] });
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address();
    const port = typeof address === "object" && address ? address.port : 0;
    const response = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ status: "ok" });
    const prefixed = await fetch(`http://127.0.0.1:${port}/v1/api/health`);
    expect(prefixed.status).toBe(404);
    await app.close();
  });

  it("closes idle sockets, then the listener, and drops stragglers after 5s", async () => {
    vi.stubEnv("SHUTDOWN_DRAIN_MS", "0");
    vi.useFakeTimers();
    try {
      const order: string[] = [];
      let callback: ((error?: Error) => void) | undefined;
      const server = {
        closeIdleConnections() {
          order.push("idle");
        },
        close(cb?: (error?: Error) => void) {
          order.push("close");
          callback = cb;
        },
        closeAllConnections() {
          order.push("all");
          callback?.();
        },
      };
      const jobs = { stopGracefully: async () => undefined };
      const prisma = { $disconnect: async () => undefined };
      const coordinator = new ShutdownCoordinator(
        jobs as unknown as WebhookJobs,
        prisma as unknown as PrismaService,
        { httpAdapter: { getHttpServer: () => server } } as never,
      );
      const pending = coordinator.beforeApplicationShutdown("SIGTERM");
      await vi.advanceTimersByTimeAsync(5_000);
      await pending;
      expect(order).toEqual(["idle", "close", "all"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sets keep-alive timeouts and connection close while draining", async () => {
    installDrainHeaders();
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/plain", connection: "keep-alive" });
      res.end("ok");
    });
    configureHttpTimeouts(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      expect(server.keepAliveTimeout).toBe(65_000);
      expect(server.headersTimeout).toBe(66_000);
      const open = await fetch(`http://127.0.0.1:${port}/`);
      expect(open.headers.get("connection")).not.toBe("close");
      markDraining();
      const closed = await fetch(`http://127.0.0.1:${port}/`);
      expect(closed.status).toBe(200);
      expect(closed.headers.get("connection")).toBe("close");
      expect(await closed.text()).toBe("ok");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("does not drain when the app closes without a signal", async () => {
    const jobs = { stopGracefully: async () => { throw new Error("stopped"); } };
    const prisma = { $disconnect: async () => { throw new Error("closed"); } };
    const coordinator = new ShutdownCoordinator(jobs as unknown as WebhookJobs, prisma as unknown as PrismaService);
    await coordinator.beforeApplicationShutdown();
    await coordinator.onApplicationShutdown();
    expect(isDraining()).toBe(false);
  });
});
