import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { schedulerEnabled } from "@sabbaq/core";
import { DeskService } from "./desk.service";
import { truncateError, webhookInboxConfig, WebhookInbox } from "./webhook-inbox";

export const WEBHOOK_QUEUE = "webhook-ingest";
export const SCHEDULER_QUEUE = "scheduler-tick";
/** Seconds field keeps the previous 5 second SLA and token-health cadence. */
export const SCHEDULER_CRON = "*/5 * * * * *";

export interface BossStartOptions {
  connectionString: string;
  schema: string;
  schedule: boolean;
}

export interface BossHandle {
  on(event: "error", handler: (error: Error) => void): void;
  start(): Promise<unknown>;
  createQueue(name: string, options?: Record<string, unknown>): Promise<void>;
  work(
    name: string,
    options: { batchSize?: number },
    handler: (jobs: Array<{ data?: { id?: string } }>) => Promise<void>,
  ): Promise<string>;
  send(name: string, data: object, options?: { singletonKey?: string }): Promise<string | null>;
  schedule(
    name: string,
    cron: string,
    data?: object | null,
    options?: { singletonKey?: string; singletonSeconds?: number },
  ): Promise<void>;
  stop(options?: { graceful?: boolean; timeout?: number }): Promise<void>;
}

export type BossFactory = (options: BossStartOptions) => BossHandle | Promise<BossHandle>;

@Injectable()
export class WebhookJobs implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(WebhookJobs.name);
  private boss: BossHandle | null = null;

  constructor(
    private readonly inbox: WebhookInbox,
    private readonly desk: DeskService,
    @Optional() private readonly bossFactory?: BossFactory,
  ) {}

  async onModuleInit(): Promise<void> {
    const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
    if (!databaseUrl) {
      this.log.warn("Webhook queue skipped because DATABASE_URL is unset");
      return;
    }
    const limits = webhookInboxConfig();
    const publishSchedule = schedulerEnabled();
    const factory = this.bossFactory ?? defaultBoss;
    const boss = await factory({
      connectionString: databaseUrl,
      schema: limits.schema,
      schedule: publishSchedule,
    });
    boss.on("error", (error) => {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`pg-boss: ${truncateError(message)}`);
    });
    await boss.start();
    await boss.createQueue(WEBHOOK_QUEUE, {
      retryLimit: Math.max(0, limits.maxAttempts - 1),
      retryDelay: limits.retrySeconds,
      retryBackoff: true,
      expireInSeconds: Math.max(60, limits.staleMinutes * 60),
    });
    await boss.work(WEBHOOK_QUEUE, { batchSize: 1 }, async (jobs) => {
      for (const job of jobs) {
        const id = job.data?.id;
        if (typeof id !== "string" || !id) continue;
        await this.inbox.process(id);
      }
    });
    await boss.createQueue(SCHEDULER_QUEUE, { retryLimit: 0, expireInSeconds: 30 });
    await boss.work(SCHEDULER_QUEUE, { batchSize: 1 }, async () => {
      await this.sweepQueued();
      await this.desk.runSchedulerTick();
    });
    if (publishSchedule) {
      await boss.schedule(SCHEDULER_QUEUE, SCHEDULER_CRON, {}, { singletonKey: "scheduler-tick", singletonSeconds: 5 });
    }
    this.boss = boss;
    await this.sweepQueued();
  }

  async onModuleDestroy(): Promise<void> {
    const boss = this.boss;
    this.boss = null;
    if (!boss) return;
    await boss.stop({ graceful: true, timeout: 10_000 });
  }

  async enqueue(ids: string[]): Promise<void> {
    const unique = [...new Set(ids.filter((id) => id.trim()))];
    if (unique.length === 0) return;
    const boss = this.boss;
    if (!boss) throw new Error("Webhook queue is not running");
    for (const id of unique) {
      await boss.send(WEBHOOK_QUEUE, { id }, { singletonKey: id });
    }
  }

  private async sweepQueued(): Promise<void> {
    try {
      const ids = await this.inbox.sweep();
      if (ids.length > 0) await this.enqueue(ids);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Webhook sweep failed: ${truncateError(message)}`);
    }
  }
}

async function defaultBoss(options: BossStartOptions): Promise<BossHandle> {
  const { PgBoss } = await import("pg-boss");
  const boss = new PgBoss({
    connectionString: options.connectionString,
    schema: options.schema,
    schedule: options.schedule,
    max: 3,
    cronWorkerIntervalSeconds: 5,
  });
  return {
    on(event, handler) {
      boss.on(event, handler);
    },
    start: () => boss.start(),
    createQueue: (name, queueOptions) => boss.createQueue(name, queueOptions),
    work: (name, workOptions, handler) => boss.work(name, workOptions, handler),
    send: (name, data, sendOptions) => boss.send(name, data, sendOptions),
    schedule: (name, cron, data, scheduleOptions) => boss.schedule(name, cron, data ?? undefined, scheduleOptions),
    stop: (stopOptions) => boss.stop(stopOptions),
  };
}
