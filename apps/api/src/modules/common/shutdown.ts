import { BeforeApplicationShutdown, Injectable, Logger, OnApplicationShutdown, Optional } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { WebhookJobs } from "../whatsapp/webhook-jobs";
import { isShutdownSignal, markDraining, shutdownDrainMs, waitForDrain } from "./drain-flag";
import { PrismaService } from "./prisma.service";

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
    this.dropIdleConnections();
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
  }

  private dropIdleConnections(): void {
    const adapter = this.http?.httpAdapter as { getHttpServer?: () => { closeIdleConnections?: () => void } } | undefined;
    try {
      adapter?.getHttpServer?.()?.closeIdleConnections?.();
    } catch {
      this.log.warn("idle connections were not closed");
    }
  }
}
