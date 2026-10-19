import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { isDraining } from "../common/drain-flag";
import { productMode, schedulerEnabled, WEEKLY_REPORT_CRON, WEEKLY_REPORT_QUEUE } from "@sabbaq/core";
import { CRM_EXPIRE_SECONDS, CRM_RETRY_DELAY_SECONDS, CRM_RETRY_LIMIT, CRM_WEBHOOK_QUEUE } from "./crm-webhook";
import { DeskService, SCHEDULER_TICK_TIMEOUT_MS } from "../desk/desk.service";
import { InboundEmailService } from "../mail/inbound-email";
import { KnowledgeIngest } from "../knowledge/knowledge-ingest";
import { PrismaService } from "../common/prisma.service";
import { touchHeartbeat } from "../admin/system-queues";
import { truncateError, webhookInboxConfig, WebhookInbox } from "./webhook-inbox";
import { ADMIN_ROLLUP_CRON, ADMIN_ROLLUP_QUEUE } from "../admin/rollup";

/** Previous live queue. Its policy stays `standard` and it is not deleted. New work uses WEBHOOK_QUEUE. */
export const WEBHOOK_QUEUE_PREVIOUS = "webhook-ingest";
export const WEBHOOK_QUEUE = "webhook-ingest-v2";
export const SCHEDULER_QUEUE = "scheduler-tick";
export const KNOWLEDGE_QUEUE = "knowledge-ingest";
/** One source per job. Embedding concurrency is capped separately in the OpenAI client. */
const KNOWLEDGE_EXPIRE_SECONDS = 15 * 60;
export const VIEWING_REMINDER_QUEUE = "viewing-reminder";
export const INBOUND_EMAIL_QUEUE = "inbound-email";

export function viewingReminderSingletonKey(conversationId: string, startsAt: string): string {
  return `viewing:${conversationId}:${startsAt}`;
}
/** pg-boss cron does not fire faster than once a minute. The publisher arms the next tick on an interval. */
export const SCHEDULER_INTERVAL_SECONDS = 15;
/**
 * How long the armed job stays queued. This must be shorter than the arm interval.
 * A 15s sendAfter is still queued when the next arm runs, pg-boss drops that singleton,
 * and the tick lands about every 30s.
 */
export const SCHEDULER_SEND_AFTER_SECONDS = 1;
/** Matches the scheduler transaction timeout so the job is not expired while the tick is open. */
export const SCHEDULER_EXPIRE_SECONDS = SCHEDULER_TICK_TIMEOUT_MS / 1000;

/**
 * Start times of ticks that are not dropped as a duplicate singleton.
 * A job stays queued until its sendAfter elapses. An arm at that instant still
 * sees the previous job, so it is skipped. With a 1s sendAfter the period is
 * the 15s arm interval. With a 15s sendAfter the period doubles.
 */
export function schedulerTickTimes(
  arms: number,
  intervalSeconds = SCHEDULER_INTERVAL_SECONDS,
  sendAfterSeconds = SCHEDULER_SEND_AFTER_SECONDS,
): number[] {
  const starts: number[] = [];
  let queuedUntil = -1;
  for (let arm = 0; arm < arms; arm += 1) {
    const at = arm * intervalSeconds;
    if (at <= queuedUntil) continue;
    queuedUntil = at + sendAfterSeconds;
    starts.push(queuedUntil);
  }
  return starts;
}
const START_RETRY_MS = 5_000;

export interface BossStartOptions {
  connectionString: string;
  schema: string;
  schedule: boolean;
}

export interface WebhookWorkOptions {
  batchSize?: number;
  localConcurrency?: number;
  pollingIntervalSeconds?: number;
}

export interface BossHandle {
  on(event: "error", handler: (error: Error) => void): void;
  start(): Promise<unknown>;
  createQueue(name: string, options?: Record<string, unknown>): Promise<void>;
  updateQueue(name: string, options?: Record<string, unknown>): Promise<void>;
  getQueue(name: string): Promise<{ policy?: string } | null>;
  deleteQueue(name: string): Promise<void>;
  work(
    name: string,
    options: WebhookWorkOptions,
    handler: (jobs: Array<{ data?: { id?: string; conversationId?: string; startsAt?: string } }>) => Promise<void>,
  ): Promise<string>;
  send(name: string, data: object | null, options?: { singletonKey?: string }): Promise<string | null>;
  sendAfter(
    name: string,
    data: object | null,
    options: { singletonKey?: string } | null,
    seconds: number,
  ): Promise<string | null>;
  schedule(name: string, cron: string, data: null, options: { tz: string }): Promise<void>;
  unschedule(name: string): Promise<void>;
  /** created and retry jobs. Does not drop the queue. */
  deleteQueuedJobs(name: string): Promise<void>;
  /** completed, cancelled, and failed jobs. Does not drop the queue. */
  deleteStoredJobs(name: string): Promise<void>;
  stop(options?: { graceful?: boolean; timeout?: number }): Promise<void>;
}

export type BossFactory = (options: BossStartOptions) => BossHandle | Promise<BossHandle>;

@Injectable()
export class WebhookJobs implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(WebhookJobs.name);
  private boss: BossHandle | null = null;
  private starting = false;
  private stopped = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private armTimer: ReturnType<typeof setInterval> | null = null;
  private databaseUrl = "";

  constructor(
    private readonly inbox: WebhookInbox,
    private readonly desk: DeskService,
    @Optional() private readonly bossFactory?: BossFactory,
    @Optional() private readonly knowledge?: KnowledgeIngest,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly inboundEmail?: InboundEmailService,
  ) {}

  async onModuleInit(): Promise<void> {
    const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
    if (!databaseUrl) {
      this.log.warn("Webhook queue skipped because DATABASE_URL is unset");
      return;
    }
    this.databaseUrl = databaseUrl;
    await this.startBoss();
  }

  async onModuleDestroy(): Promise<void> {
    if (isDraining()) return;
    await this.stopGracefully();
  }

  /** Finish the current job or let pg-boss release it when the timeout lands. */
  async stopGracefully(): Promise<void> {
    this.stopped = true;
    this.knowledge?.attach(null);
    this.inboundEmail?.attach(null);
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.armTimer) {
      clearInterval(this.armTimer);
      this.armTimer = null;
    }
    const boss = this.boss;
    this.boss = null;
    if (!boss) return;
    await boss.stop({ graceful: true, timeout: 10_000 });
  }

  /** One job per delivery. A second send with the same key stays queued once. */
  async enqueueCrm(id: string): Promise<void> {
    const boss = this.boss;
    if (!boss) throw new Error("CRM webhook queue is not running");
    await boss.send(CRM_WEBHOOK_QUEUE, { id }, { singletonKey: `crm:${id}` });
  }

  /** One delayed job per viewing start time. A second call with the same key stays queued once. */
  async scheduleViewingReminder(conversationId: string, startsAt: string, at: Date): Promise<void> {
    const boss = this.boss;
    if (!boss) {
      this.log.warn("Viewing reminder was not scheduled because pg-boss is down");
      return;
    }
    const seconds = Math.max(1, Math.ceil((at.getTime() - Date.now()) / 1000));
    await boss.sendAfter(
      VIEWING_REMINDER_QUEUE,
      { conversationId, startsAt },
      { singletonKey: viewingReminderSingletonKey(conversationId, startsAt) },
      seconds,
    );
  }

  async retryJob(id: string): Promise<void> {
    const boss = this.boss as { retry?: (queue: string, jobId: string) => Promise<void> } | null;
    if (!boss?.retry) throw new Error("queue down");
    await boss.retry(WEBHOOK_QUEUE, id);
  }

  private async touchScheduler(): Promise<void> {
    const store = this.prisma?.schedulerHeartbeat;
    if (!store?.upsert) return;
    try {
      await touchHeartbeat(store);
    } catch {
      this.log.warn("scheduler heartbeat was not written");
    }
  }

  async enqueue(ids: string[]): Promise<void> {
    const unique = [...new Set(ids.filter((id) => id.trim()))];
    if (unique.length === 0) return;
    const boss = this.boss;
    if (!boss) throw new Error("Webhook queue is not running");
    for (const id of unique) {
      const singletonKey = await this.inbox.leadKey(id);
      await boss.send(WEBHOOK_QUEUE, { id }, { singletonKey });
    }
  }

  /** One attempt. A failure is logged and retried in the background so the API keeps accepting inserts. */
  private async startBoss(): Promise<void> {
    if (this.stopped || this.boss || this.starting || !this.databaseUrl) return;
    this.starting = true;
    let boss: BossHandle | null = null;
    try {
      const limits = webhookInboxConfig();
      const publishSchedule = schedulerEnabled();
      const factory = this.bossFactory ?? defaultBoss;
      boss = await factory({
        connectionString: this.databaseUrl,
        schema: limits.schema,
        schedule: true,
      });
      boss.on("error", (error) => {
        const message = error instanceof Error ? error.message : "error";
        this.log.warn(`pg-boss: ${truncateError(message)}`);
      });
      await boss.start();
      await this.attach(boss, limits);
      this.boss = boss;
      this.desk.setViewingReminderScheduler?.((conversationId, startsAt, at) =>
        this.scheduleViewingReminder(conversationId, startsAt, at),
      );
      this.desk.setCrmEnqueue?.((id) => this.enqueueCrm(id));
      this.inboundEmail?.attach({
        enqueue: (id, at) => this.enqueueInbound(id, at),
      });
      await this.adoptQueued();
      await this.sweepQueued();
      await this.startKnowledge(boss, publishSchedule);
      if (publishSchedule) await this.armPublisher();
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`pg-boss start failed: ${truncateError(message)}. Webhooks stay insert-only until the queue retries.`);
      if (boss && boss !== this.boss) {
        try {
          await boss.stop({ graceful: false, timeout: 1_000 });
        } catch {
          this.log.warn("pg-boss stop after a failed start did not complete");
        }
      }
      this.boss = null;
      this.scheduleRetry();
    } finally {
      this.starting = false;
    }
  }

  private async attach(boss: BossHandle, limits: ReturnType<typeof webhookInboxConfig>): Promise<void> {
    const webhookQueue = {
      retryLimit: Math.max(0, limits.maxAttempts - 1),
      retryDelay: limits.retrySeconds,
      retryBackoff: true,
      expireInSeconds: Math.max(60, limits.staleMinutes * 60),
      policy: "key_strict_fifo",
    };
    await boss.createQueue(WEBHOOK_QUEUE, webhookQueue);
    await boss.updateQueue(WEBHOOK_QUEUE, {
      retryLimit: webhookQueue.retryLimit,
      retryDelay: webhookQueue.retryDelay,
      retryBackoff: true,
      expireInSeconds: webhookQueue.expireInSeconds,
    });
    await this.retirePreviousQueue(boss);
    await boss.work(
      WEBHOOK_QUEUE,
      { batchSize: 1, localConcurrency: 5, pollingIntervalSeconds: 0.5 },
      async (jobs) => {
        for (const job of jobs) {
          const id = job.data?.id;
          if (typeof id !== "string" || !id) continue;
          await this.completeJob(id);
        }
      },
    );
    const schedulerQueue = {
      retryLimit: 0,
      expireInSeconds: SCHEDULER_EXPIRE_SECONDS,
      policy: "stately",
    };
    await this.ensureSchedulerQueue(boss, schedulerQueue);
    await boss.work(SCHEDULER_QUEUE, { batchSize: 1, pollingIntervalSeconds: 0.5 }, async () => {
      await this.touchScheduler();
      await this.sweepQueued();
      await this.sweepKnowledge();
      await this.inboundEmail?.sweepDue();
      await this.desk.runSchedulerTick();
    });
    await boss.createQueue(INBOUND_EMAIL_QUEUE, {
      retryLimit: 2,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: 120,
      policy: "exclusive",
    });
    await boss.work(INBOUND_EMAIL_QUEUE, { batchSize: 1, pollingIntervalSeconds: 1 }, async (jobs) => {
      for (const job of jobs) {
        const id = job.data?.id;
        if (typeof id !== "string" || !id || !this.inboundEmail) continue;
        await this.completeInbound(id);
      }
    });
    await boss.createQueue(VIEWING_REMINDER_QUEUE, {
      retryLimit: 2,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: 120,
      policy: "exclusive",
    });
    await boss.createQueue(ADMIN_ROLLUP_QUEUE, { retryLimit: 1, expireInSeconds: 600 });
    await boss.work(ADMIN_ROLLUP_QUEUE, { batchSize: 1 }, async () => undefined);
    await boss.createQueue(WEEKLY_REPORT_QUEUE, { retryLimit: 1, expireInSeconds: 600 });
    await boss.work(WEEKLY_REPORT_QUEUE, { batchSize: 1 }, async () => {
      if (!productMode()) return;
      await this.desk.sendDueWeeklyReports();
    });
    await boss.schedule(ADMIN_ROLLUP_QUEUE, ADMIN_ROLLUP_CRON, null, { tz: "Asia/Dubai" });
    await boss.schedule(WEEKLY_REPORT_QUEUE, WEEKLY_REPORT_CRON, null, { tz: "Asia/Dubai" });
    await boss.createQueue(CRM_WEBHOOK_QUEUE, {
      retryLimit: CRM_RETRY_LIMIT,
      retryDelay: CRM_RETRY_DELAY_SECONDS,
      retryBackoff: true,
      expireInSeconds: CRM_EXPIRE_SECONDS,
    });
    await boss.work(CRM_WEBHOOK_QUEUE, { batchSize: 1, pollingIntervalSeconds: 2 }, async (jobs) => {
      for (const job of jobs) {
        const id = job.data?.id;
        if (typeof id !== "string" || !id) continue;
        const extra = job as { retryCount?: number; retrycount?: number; retryLimit?: number; retrylimit?: number };
        const retryCount = typeof extra.retryCount === "number" ? extra.retryCount : typeof extra.retrycount === "number" ? extra.retrycount : 0;
        const retryLimit = typeof extra.retryLimit === "number" ? extra.retryLimit : typeof extra.retrylimit === "number" ? extra.retrylimit : CRM_RETRY_LIMIT;
        await this.desk.deliverCrmWebhook(id, { attempt: retryCount + 1, final: retryCount >= retryLimit });
      }
    });
    await boss.work(VIEWING_REMINDER_QUEUE, { batchSize: 1, pollingIntervalSeconds: 2 }, async (jobs) => {
      for (const job of jobs) {
        const conversationId = job.data?.conversationId;
        const startsAt = job.data?.startsAt;
        if (typeof conversationId !== "string" || typeof startsAt !== "string") continue;
        await this.desk.sendScheduledViewingReminder(conversationId, startsAt);
      }
    });
    try {
      await boss.unschedule(SCHEDULER_QUEUE);
      await boss.deleteQueuedJobs(SCHEDULER_QUEUE);
      await boss.deleteStoredJobs(SCHEDULER_QUEUE);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`pg-boss unschedule failed: ${truncateError(message)}`);
    }
  }

  /** Drop leftover jobs on the old queue. The queue row stays so an in-flight worker is not deleted out from under itself. */
  private async retirePreviousQueue(boss: BossHandle): Promise<void> {
    try {
      await boss.deleteQueuedJobs(WEBHOOK_QUEUE_PREVIOUS);
      await boss.deleteStoredJobs(WEBHOOK_QUEUE_PREVIOUS);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Old webhook queue was left in place: ${truncateError(message)}`);
    }
  }

  /** Record the inbox outcome and always complete the pg-boss job. A failed row retries from nextAttemptAt. */
  private async completeJob(id: string): Promise<void> {
    try {
      const outcome = await this.inbox.process(id);
      if (outcome.wake) await this.enqueue([outcome.wake]);
      if (outcome.deferred) await this.enqueueRetry(id);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Webhook ${id} failed: ${truncateError(message)}`);
      try {
        await this.enqueueRetry(id);
      } catch (retryError) {
        const retryMessage = retryError instanceof Error ? retryError.message : "error";
        this.log.warn(`Webhook ${id} retry was not scheduled: ${truncateError(retryMessage)}`);
      }
    }
  }

  private async enqueueInbound(id: string, at: Date): Promise<void> {
    const boss = this.boss;
    if (!boss) return;
    const seconds = Math.max(0, Math.ceil((at.getTime() - Date.now()) / 1000));
    const options = { singletonKey: `mail:${id}` };
    if (seconds <= 1) await boss.send(INBOUND_EMAIL_QUEUE, { id }, options);
    else await boss.sendAfter(INBOUND_EMAIL_QUEUE, { id }, options, seconds);
  }

  private async completeInbound(id: string): Promise<void> {
    if (!this.inboundEmail) return;
    try {
      const outcome = await this.inboundEmail.process(id);
      if (outcome.retryAt) await this.enqueueInbound(id, outcome.retryAt);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Inbound email ${id} failed: ${truncateError(message)}`);
      try {
        const retry = await this.inboundEmail.release(id, message);
        if (retry) await this.enqueueInbound(id, new Date(Date.now() + 30_000));
      } catch (retryError) {
        const retryMessage = retryError instanceof Error ? retryError.message : "error";
        this.log.warn(`Inbound email ${id} retry was not scheduled: ${truncateError(retryMessage)}`);
      }
    }
  }

  private async enqueueRetry(id: string): Promise<void> {
    const boss = this.boss;
    const at = await this.inbox.retryAt(id);
    if (!boss || !at) return;
    const seconds = Math.max(1, Math.ceil((at.getTime() - Date.now()) / 1000));
    const singletonKey = await this.inbox.leadKey(id);
    await boss.sendAfter(WEBHOOK_QUEUE, { id }, { singletonKey }, seconds);
  }

  /** createQueue does not change an existing policy. Recreate so the tick stays a single singleton. */
  private async ensureSchedulerQueue(boss: BossHandle, options: Record<string, unknown>): Promise<void> {
    await boss.createQueue(SCHEDULER_QUEUE, options);
    const current = await boss.getQueue(SCHEDULER_QUEUE);
    if (current && current.policy && current.policy !== "stately") {
      await boss.deleteQueue(SCHEDULER_QUEUE);
      await boss.createQueue(SCHEDULER_QUEUE, options);
    }
    await boss.updateQueue(SCHEDULER_QUEUE, {
      retryLimit: 0,
      expireInSeconds: SCHEDULER_EXPIRE_SECONDS,
    });
  }

  /** Only the publisher process arms the next tick. The advisory lock keeps a single runner. */
  private async armPublisher(): Promise<void> {
    if (this.stopped || this.armTimer) return;
    await this.armScheduler();
    if (this.stopped || this.armTimer) return;
    this.armTimer = setInterval(() => {
      void this.armScheduler();
    }, SCHEDULER_INTERVAL_SECONDS * 1000);
    this.armTimer.unref?.();
  }

  private async armScheduler(): Promise<void> {
    const boss = this.boss;
    if (!boss || this.stopped) return;
    try {
      await boss.sendAfter(SCHEDULER_QUEUE, {}, { singletonKey: "scheduler-tick" }, SCHEDULER_SEND_AFTER_SECONDS);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Scheduler tick was not armed: ${truncateError(message)}`);
    }
  }

  /**
   * The queue is created and worked in every process. The FAQ copy runs where the scheduler is
   * published so a fleet does not race on it; it is idempotent either way.
   */
  private async startKnowledge(boss: BossHandle, publisher: boolean): Promise<void> {
    const knowledge = this.knowledge;
    if (!knowledge) return;
    try {
      await boss.createQueue(KNOWLEDGE_QUEUE, { retryLimit: 0, expireInSeconds: KNOWLEDGE_EXPIRE_SECONDS });
      await boss.work(KNOWLEDGE_QUEUE, { batchSize: 1, localConcurrency: 2, pollingIntervalSeconds: 2 }, async (jobs) => {
        for (const job of jobs) await this.runKnowledgeJob((job.data ?? {}) as { sourceId?: unknown; workspaceId?: unknown });
      });
      knowledge.attach(async (sourceId, workspaceId, delaySeconds) => {
        const current = this.boss;
        if (!current) throw new Error("Knowledge queue is not running");
        const data = { sourceId, workspaceId };
        if (delaySeconds && delaySeconds > 0) await current.sendAfter(KNOWLEDGE_QUEUE, data, { singletonKey: sourceId }, delaySeconds);
        else await current.send(KNOWLEDGE_QUEUE, data, { singletonKey: sourceId });
      });
      if (publisher) await knowledge.migrateFaqs();
      await this.sweepKnowledge();
    } catch (error) {
      this.log.warn(`Knowledge queue did not start: ${truncateError(error instanceof Error ? error.message : "error")}`);
    }
  }

  private async runKnowledgeJob(data: { sourceId?: unknown; workspaceId?: unknown }): Promise<void> {
    const knowledge = this.knowledge;
    if (!knowledge || typeof data.sourceId !== "string" || typeof data.workspaceId !== "string") return;
    const outcome = await knowledge.process(data.sourceId, data.workspaceId);
    if (outcome.status === "error" && outcome.retryInSeconds !== null) {
      await knowledge.request(data.sourceId, data.workspaceId, outcome.retryInSeconds);
    }
  }

  private async sweepKnowledge(): Promise<void> {
    const knowledge = this.knowledge;
    if (!knowledge) return;
    try {
      for (const item of await knowledge.sweep()) await knowledge.request(item.sourceId, item.workspaceId);
    } catch (error) {
      this.log.warn(`Knowledge sweep failed: ${truncateError(error instanceof Error ? error.message : "error")}`);
    }
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.startBoss();
    }, START_RETRY_MS);
    this.retryTimer.unref?.();
  }

  private async adoptQueued(): Promise<void> {
    try {
      const ids = await this.inbox.adopt();
      if (ids.length > 0) await this.enqueue(ids);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      this.log.warn(`Webhook adopt failed: ${truncateError(message)}`);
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
  });
  return {
    on(event, handler) {
      boss.on(event, handler);
    },
    start: () => boss.start(),
    createQueue: (name, queueOptions) => boss.createQueue(name, queueOptions),
    updateQueue: (name, queueOptions) => boss.updateQueue(name, queueOptions),
    getQueue: (name) => boss.getQueue(name),
    deleteQueue: (name) => boss.deleteQueue(name),
    work: (name, workOptions, handler) => boss.work(name, workOptions, handler),
    send: (name, data, sendOptions) => boss.send(name, data, sendOptions),
    sendAfter: (name, data, sendOptions, seconds) => boss.sendAfter(name, data, sendOptions, seconds),
    schedule: (name, cron, data, options) => boss.schedule(name, cron, data, options),
    unschedule: (name) => boss.unschedule(name),
    deleteQueuedJobs: (name) => boss.deleteQueuedJobs(name),
    deleteStoredJobs: (name) => boss.deleteStoredJobs(name),
    stop: (stopOptions) => boss.stop(stopOptions),
  };
}
