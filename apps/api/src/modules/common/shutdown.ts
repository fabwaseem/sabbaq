import { ServerResponse } from "node:http";
import { BeforeApplicationShutdown, Injectable, Logger, OnApplicationShutdown, Optional } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { WebhookJobs } from "../whatsapp/webhook-jobs";
import {
  announceExit,
  flushLogs,
  inFlightCount,
  isDraining,
  isShutdownSignal,
  markDraining,
  rememberServer,
  shutdownDrainMs,
  waitForDrain,
} from "./drain-flag";
import { PrismaService } from "./prisma.service";

const INFLIGHT_MS = 5_000;
const KEEP_ALIVE_MS = 65_000;
const HEADERS_TIMEOUT_MS = 66_000;

type Closable = {
  close?: (callback?: (error?: Error) => void) => void;
  closeIdleConnections?: () => void;
  closeAllConnections?: () => void;
  keepAliveTimeout?: number;
  headersTimeout?: number;
};

function markConnectionClose(res: ServerResponse, args?: unknown[]): void {
  if (res.headersSent) return;
  try {
    res.setHeader("Connection", "close");
  } catch {
    /* headers already going out */
  }
  if (!args) return;
  for (let i = 1; i < args.length; i += 1) {
    const headers = args[i];
    if (!headers || typeof headers !== "object") continue;
    if (Array.isArray(headers)) headers.push("Connection", "close");
    else {
      (headers as { connection?: string; Connection?: string }).connection = "close";
      (headers as { connection?: string; Connection?: string }).Connection = "close";
    }
  }
}

/** Every response written while draining tells Traefik not to reuse the socket. */
export function installDrainHeaders(): void {
  const writeHead = ServerResponse.prototype.writeHead as typeof ServerResponse.prototype.writeHead & {
    __sabbaqWriteHead?: boolean;
  };
  if (writeHead.__sabbaqWriteHead) return;
  function wrapped(this: ServerResponse, ...args: unknown[]) {
    if (isDraining()) markConnectionClose(this, args);
    return writeHead.apply(this, args as never);
  }
  const patched = wrapped as typeof ServerResponse.prototype.writeHead & { __sabbaqWriteHead?: boolean };
  patched.__sabbaqWriteHead = true;
  ServerResponse.prototype.writeHead = patched;
}

export function configureHttpTimeouts(server: Closable | undefined): void {
  if (!server) return;
  server.keepAliveTimeout = KEEP_ALIVE_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  rememberServer(server);
}

@Injectable()
export class ShutdownCoordinator implements BeforeApplicationShutdown, OnApplicationShutdown {
  private readonly log = new Logger(ShutdownCoordinator.name);

  constructor(
    private readonly jobs: WebhookJobs,
    private readonly prisma: PrismaService,
    @Optional() private readonly http?: HttpAdapterHost,
  ) {}

  async beforeApplicationShutdown(signal?: string): Promise<void> {
    if (!isShutdownSignal(signal)) return;
    markDraining();
    this.log.log(`draining for ${shutdownDrainMs()}ms`);
    await waitForDrain();
    await this.closeHttp();
  }

  async onApplicationShutdown(signal?: string): Promise<void> {
    if (!isShutdownSignal(signal)) return;
    try {
      await this.jobs.stopGracefully();
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`queue stop failed: ${message}`);
    }
    try {
      await this.prisma.$disconnect();
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`database disconnect failed: ${message}`);
    }
    announceExit();
    await flushLogs();
  }

  private server(): Closable | undefined {
    const adapter = this.http?.httpAdapter as { getHttpServer?: () => Closable } | undefined;
    try {
      return adapter?.getHttpServer?.();
    } catch {
      return undefined;
    }
  }

  private async closeHttp(): Promise<void> {
    const server = this.server();
    console.log("closing server");
    if (!server?.close) {
      console.log(`closed, in-flight=${inFlightCount()}`);
      return;
    }
    try {
      server.closeIdleConnections?.();
    } catch {
      this.log.warn("idle connections were not closed");
    }
    await new Promise<void>((resolve) => {
      const hard = setTimeout(() => {
        try {
          server.closeAllConnections?.();
        } catch {
          /* already gone */
        }
      }, INFLIGHT_MS);
      try {
        server.close?.(() => {
          clearTimeout(hard);
          console.log(`closed, in-flight=${inFlightCount()}`);
          resolve();
        });
      } catch {
        clearTimeout(hard);
        console.log(`closed, in-flight=${inFlightCount()}`);
        resolve();
      }
    });
  }
}
