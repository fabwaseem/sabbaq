import { createHash } from "crypto";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "../../generated/prisma/client";
import { parseCloudWebhook, type EchoEvent, type HistoryEvent, type StateSyncEvent, type StatusEvent, type WebhookEvent } from "@sabbaq/core";
import { paddleFacts, type PaddleEvent } from "../billing/paddle-webhook";
import { PrismaService } from "../common/prisma.service";
import { withWorkspace } from "../workspace/workspace-scope";

export const LAST_ERROR_LIMIT = 500;

export type WebhookStatus = "pending" | "processing" | "done" | "failed" | "dead";

export interface MetaWebhookPayload {
  slug: string | null;
  event: WebhookEvent;
}

export interface PaddleWebhookPayload {
  provider: "paddle";
  paddle: PaddleEvent;
}

export type WebhookPayload = MetaWebhookPayload | PaddleWebhookPayload;

export interface NewWebhookRow {
  dedupeKey: string;
  payload: MetaWebhookPayload;
}

export interface NewPaddleRow {
  dedupeKey: string;
  payload: PaddleWebhookPayload;
  workspaceId: string | null;
  lane: string;
}

export interface WebhookEventRow {
  id: string;
  provider: string;
  dedupeKey: string;
  workspaceId: string | null;
  payload: WebhookPayload;
  status: WebhookStatus;
  attempts: number;
  lastError: string | null;
  receivedAt: Date;
  processedAt: Date | null;
  nextAttemptAt: Date;
  lane: string;
}

export interface WebhookEventSummary {
  id: string;
  provider: string;
  workspaceId: string | null;
  status: WebhookStatus;
  attempts: number;
  lastError: string | null;
  receivedAt: Date;
  processedAt: Date | null;
  nextAttemptAt: Date;
}

export interface TransitionPatch {
  status?: WebhookStatus;
  attempts?: number;
  incrementAttempts?: boolean;
  lastError?: string | null;
  processedAt?: Date | null;
  nextAttemptAt?: Date;
  workspaceId?: string | null;
  lane?: string;
  expectedNextAttemptAt?: Date;
}

export interface WebhookEventStore {
  insertMany(rows: NewWebhookRow[]): Promise<void>;
  /** One Paddle event. A duplicate dedupe key is skipped, not an error. */
  insertPaddle(row: NewPaddleRow): Promise<void>;
  listByDedupeKeys(keys: string[]): Promise<Array<Pick<WebhookEventRow, "id" | "dedupeKey" | "status">>>;
  findById(id: string): Promise<WebhookEventRow | null>;
  transition(id: string, from: WebhookStatus[], patch: TransitionPatch): Promise<WebhookEventRow | null>;
  listStale(cutoff: Date, limit: number): Promise<Array<Pick<WebhookEventRow, "id" | "status" | "nextAttemptAt">>>;
  listUnresolved(limit: number): Promise<WebhookEventSummary[]>;
  /** An earlier pending, processing, or failed event on this lane. Done and dead do not block. */
  earlierOpen(lane: string, receivedAt: Date, id: string): Promise<{ id: string } | null>;
  /** The next event on this lane that may run. Null while an earlier one is still open or waiting out its backoff. */
  nextReady(lane: string, now: Date): Promise<string | null>;
  listOpen(limit: number): Promise<Array<{ id: string; status: WebhookStatus; nextAttemptAt: Date }>>;
  listDueFailed(now: Date, limit: number): Promise<string[]>;
}

export interface WebhookDesk {
  workspaceForWebhook(phoneNumberId: string, slug?: string, wabaId?: string): Promise<string | null>;
  inboundAlreadyStored(waMessageId: string): Promise<boolean>;
  ingest(input: {
    phone: string;
    text: string;
    selectionId?: string | null;
    buttonPayload?: string | null;
    profileName?: string;
    waMessageId?: string;
    channel: "whatsapp";
    mediaId?: string;
    voice?: boolean;
    workspaceId: string;
    phoneNumberId?: string;
  }): Promise<unknown>;
  ingestEcho(event: EchoEvent, workspaceId: string): Promise<unknown>;
  ingestHistory(event: HistoryEvent, workspaceId: string): Promise<unknown>;
  ingestStateSync(event: StateSyncEvent, workspaceId: string): Promise<unknown>;
  applyStatus(event: StatusEvent, workspaceId: string): Promise<unknown>;
  /** Inbound is stored and this attempt will not send another reply. */
  alertUnrepliedInbound(waMessageId: string): Promise<void>;
  /** Billing state machine for a verified Paddle event. Throws to retry. */
  applyPaddleEvent?(event: PaddleEvent): Promise<unknown>;
}

export interface InboxLimits {
  maxAttempts: number;
  staleMinutes: number;
  retrySeconds: number;
  schema: string;
}

const SCHEMA_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function webhookInboxConfig(env: NodeJS.ProcessEnv = process.env): InboxLimits {
  return {
    maxAttempts: positiveInt(env.WEBHOOK_INBOX_MAX_ATTEMPTS, 5, 25),
    staleMinutes: positiveInt(env.WEBHOOK_INBOX_STALE_MINUTES, 5, 24 * 60),
    retrySeconds: positiveInt(env.WEBHOOK_INBOX_RETRY_SECONDS, 2, 3600),
    schema: schemaName(env.PGBOSS_SCHEMA),
  };
}

export function retryDelayMs(attempt: number, baseSeconds: number): number {
  const exponent = Math.min(8, Math.max(0, attempt - 1));
  return baseSeconds * 1000 * 2 ** exponent;
}

export function truncateError(message: string): string {
  const clean = message.replace(/\s+/g, " ").trim();
  if (clean.length <= LAST_ERROR_LIMIT) return clean;
  return clean.slice(0, LAST_ERROR_LIMIT);
}

/** Prisma unique violation on Message.waMessageId. A second delivery must not become a second reply. */
export function isWaMessageUnique(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const row = error as { code?: unknown; meta?: { target?: unknown } };
  if (row.code !== "P2002") return false;
  const target = row.meta?.target;
  if (Array.isArray(target)) return target.some((item) => item === "waMessageId");
  if (typeof target === "string") return target.includes("waMessageId");
  return false;
}

/** One inbox row per message or status. Later duplicates in the same body are dropped. */
export function webhookRows(body: unknown, slug?: string): NewWebhookRow[] {
  const slugValue = slug?.trim() || null;
  const seen = new Set<string>();
  const rows: NewWebhookRow[] = [];
  for (const event of parseCloudWebhook(body)) {
    const dedupeKey = dedupeKeyFor(event);
    if (!dedupeKey || seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    rows.push({ dedupeKey, payload: { slug: slugValue, event } });
  }
  return rows;
}

const inboxLog = new Logger("WebhookInbox");

interface LaneEntry {
  at: number;
  id: string;
  run: () => Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

export interface ProcessOutcome {
  deferred: boolean;
  wake: string | null;
}

export class WebhookInbox {
  private readonly lanes = new Map<string, LaneEntry[]>();
  private readonly pumping = new Set<string>();
  private readonly pumpScheduled = new Set<string>();
  private readonly pumpAgain = new Set<string>();

  constructor(
    private readonly store: WebhookEventStore,
    private readonly desk: WebhookDesk,
    private readonly limits: InboxLimits = webhookInboxConfig(),
  ) {}

  /** Insert before the HTTP 200. Throws when the database write fails. */
  async stage(body: unknown, slug?: string): Promise<string[]> {
    const rows = webhookRows(body, slug);
    if (rows.length === 0) return [];
    await this.store.insertMany(rows);
    const found = await this.store.listByDedupeKeys(rows.map((row) => row.dedupeKey));
    return found.filter((row) => row.status === "pending").map((row) => row.id);
  }

  /** Insert a signature-checked Paddle event. A redelivered event id returns no id, so no second job. */
  async stagePaddle(event: PaddleEvent, workspaceHint: string | null): Promise<string[]> {
    const dedupeKey = `paddle:${event.eventId}`;
    const payload: PaddleWebhookPayload = { provider: "paddle", paddle: event };
    await this.store.insertPaddle({ dedupeKey, payload, workspaceId: workspaceHint, lane: laneFor(payload) });
    const found = await this.store.listByDedupeKeys([dedupeKey]);
    return found.filter((row) => row.status === "pending").map((row) => row.id);
  }

  /**
   * Apply one event. A retryable failure is recorded on the row and rethrown so callers can see it.
   * The pg-boss handler catches that throw, schedules nextAttemptAt, and completes the job.
   * Later events for the same lead wait until this one is done or dead.
   */
  async process(id: string, now = new Date()): Promise<ProcessOutcome> {
    const row = await this.store.findById(id);
    if (!row || row.status === "done" || row.status === "dead") return { deferred: false, wake: null };
    const lane = row.lane || laneFor(row.payload);
    if (!row.lane) await this.store.transition(id, [row.status], { lane });
    let deferred = false;
    let wake: string | null = null;
    await this.runInArrivalOrder(lane, row.receivedAt.getTime(), row.id, async () => {
      const current = await this.store.findById(id);
      if (!current || current.status === "done" || current.status === "dead") return;
      if (current.status !== "processing") {
        const blocker = await this.store.earlierOpen(lane, current.receivedAt, current.id);
        if (blocker) {
          await this.defer(id, now);
          deferred = true;
          return;
        }
      }
      await this.applyClaimed(id, now);
      const next = await this.store.nextReady(lane, now);
      wake = next && next !== id ? next : null;
    });
    return { deferred, wake };
  }

  /** When the pg-boss job should be sent again. Null once the row is done, dead, or in flight. */
  async retryAt(id: string): Promise<Date | null> {
    const row = await this.store.findById(id);
    if (!row || (row.status !== "pending" && row.status !== "failed")) return null;
    return row.nextAttemptAt;
  }

  /**
   * Pending rows are queued again. Processing rows are reset only when they are
   * older than the stale window, so a rolling deploy does not take a row another
   * container is still processing.
   */
  async adopt(now = new Date()): Promise<string[]> {
    const cutoff = new Date(now.getTime() - this.limits.staleMinutes * 60_000);
    const rows = await this.store.listOpen(500);
    const ids: string[] = [];
    for (const row of rows) {
      if (row.status === "processing") {
        if (row.nextAttemptAt.getTime() >= cutoff.getTime()) continue;
        const moved = await this.store.transition(row.id, ["processing"], { status: "pending", nextAttemptAt: now });
        if (moved) ids.push(row.id);
      } else {
        ids.push(row.id);
      }
    }
    return ids;
  }

  /** Re-queue pending and processing rows whose next attempt is older than the stale window, plus failed rows that are due. */
  async sweep(now = new Date()): Promise<string[]> {
    const cutoff = new Date(now.getTime() - this.limits.staleMinutes * 60_000);
    const rows = await this.store.listStale(cutoff, 200);
    const ids: string[] = [];
    for (const row of rows) {
      const from: WebhookStatus[] = row.status === "processing" ? ["processing"] : ["pending"];
      const moved = await this.store.transition(row.id, from, {
        status: "pending",
        nextAttemptAt: now,
        expectedNextAttemptAt: row.nextAttemptAt,
      });
      if (moved) ids.push(row.id);
    }
    const due = await this.store.listDueFailed(now, 200);
    for (const id of due) {
      if (!ids.includes(id)) ids.push(id);
    }
    return ids;
  }

  async list(): Promise<{ events: Array<Omit<WebhookEventSummary, "receivedAt" | "processedAt" | "nextAttemptAt"> & {
    receivedAt: string;
    processedAt: string | null;
    nextAttemptAt: string;
  }> }> {
    const rows = await this.store.listUnresolved(100);
    return {
      events: rows.map((row) => ({
        id: row.id,
        provider: row.provider,
        workspaceId: row.workspaceId,
        status: row.status,
        attempts: row.attempts,
        lastError: row.lastError,
        receivedAt: row.receivedAt.toISOString(),
        processedAt: row.processedAt ? row.processedAt.toISOString() : null,
        nextAttemptAt: row.nextAttemptAt.toISOString(),
      })),
    };
  }

  /** Lane used as the pg-boss singleton key so one lead stays in order across workers. */
  async leadKey(id: string): Promise<string> {
    const row = await this.store.findById(id);
    if (!row) return id;
    return row.lane || laneFor(row.payload);
  }

  /** Move a failed or dead event back to pending. A pending row is returned so a lost enqueue can be sent again. */
  async retry(id: string, now = new Date()): Promise<string> {
    const row = await this.store.findById(id);
    if (!row || row.status === "done" || row.status === "processing") throw new NotFoundException("Webhook event not found");
    if (row.status === "failed" || row.status === "dead") {
      const moved = await this.store.transition(id, [row.status], {
        status: "pending",
        attempts: 0,
        lastError: null,
        processedAt: null,
        nextAttemptAt: now,
      });
      if (!moved) throw new NotFoundException("Webhook event not found");
    }
    return row.id;
  }

  private async claim(id: string, now: Date): Promise<WebhookEventRow | null> {
    const claimed = await this.store.transition(id, ["pending", "failed"], {
      status: "processing",
      incrementAttempts: true,
      nextAttemptAt: now,
    });
    if (claimed) return claimed;
    const row = await this.store.findById(id);
    if (!row || row.status !== "processing") return null;
    const staleBefore = new Date(now.getTime() - this.limits.staleMinutes * 60_000);
    if (row.nextAttemptAt.getTime() > staleBefore.getTime()) return null;
    return this.store.transition(id, ["processing"], {
      status: "processing",
      incrementAttempts: true,
      nextAttemptAt: now,
      expectedNextAttemptAt: row.nextAttemptAt,
    });
  }

  private async finish(id: string, patch: TransitionPatch): Promise<void> {
    await this.store.transition(id, ["processing"], patch);
  }

  private async apply(row: WebhookEventRow): Promise<void> {
    if ("paddle" in row.payload) {
      if (!this.desk.applyPaddleEvent) throw new Error("Paddle events are not handled in this process");
      await this.desk.applyPaddleEvent(row.payload.paddle);
      return;
    }
    const event = row.payload.event;
    const slug = row.payload.slug ?? undefined;
    let workspaceId = row.workspaceId;
    if (!workspaceId) {
      workspaceId = await this.desk.workspaceForWebhook(event.phoneNumberId, slug, event.wabaId);
      if (workspaceId) await this.store.transition(row.id, ["processing"], { workspaceId });
    }
    if (!workspaceId) return;
    const resolved = workspaceId;
    await withWorkspace(resolved, async () => {
      if (event.kind === "message" && event.waMessageId && (await this.desk.inboundAlreadyStored(event.waMessageId))) {
        await this.desk.alertUnrepliedInbound(event.waMessageId);
        return;
      }
      if (event.kind === "echo" && event.waMessageId && (await this.desk.inboundAlreadyStored(event.waMessageId))) return;
      if (event.kind === "message") {
        await this.desk.ingest({
          phone: event.from,
          text: event.text,
          selectionId: event.selectionId,
          buttonPayload: event.buttonPayload,
          profileName: event.profileName,
          waMessageId: event.waMessageId,
          channel: "whatsapp",
          mediaId: event.mediaId,
          voice: event.voice,
          workspaceId: resolved,
          phoneNumberId: event.phoneNumberId || undefined,
        });
        return;
      }
      if (event.kind === "echo") {
        await this.desk.ingestEcho(event, resolved);
        return;
      }
      if (event.kind === "history") {
        await this.desk.ingestHistory(event, resolved);
        return;
      }
      if (event.kind === "state_sync") {
        await this.desk.ingestStateSync(event, resolved);
        return;
      }
      if (event.kind === "status") await this.desk.applyStatus(event, resolved);
    });
  }

  private async applyClaimed(id: string, now: Date): Promise<void> {
    const claimed = await this.claim(id, now);
    if (!claimed) return;
    if (claimed.attempts > this.limits.maxAttempts) {
      await this.finish(id, { status: "dead", lastError: truncateError("Exceeded retry limit"), processedAt: now });
      return;
    }
    try {
      await this.apply(claimed);
      await this.finish(id, { status: "done", lastError: null, processedAt: now });
    } catch (error) {
      if (isWaMessageUnique(error)) {
        await this.finish(id, { status: "done", lastError: null, processedAt: now });
        return;
      }
      const lastError = truncateError(errorText(error));
      if (claimed.attempts >= this.limits.maxAttempts) {
        await this.finish(id, { status: "dead", lastError, processedAt: now });
        return;
      }
      await this.finish(id, {
        status: "failed",
        lastError,
        processedAt: null,
        nextAttemptAt: new Date(now.getTime() + retryDelayMs(claimed.attempts, this.limits.retrySeconds)),
      });
      throw error;
    }
  }

  private async defer(id: string, now: Date): Promise<void> {
    await this.store.transition(id, ["pending", "failed"], {
      status: "pending",
      nextAttemptAt: new Date(now.getTime() + retryDelayMs(1, this.limits.retrySeconds)),
    });
  }

  /** Overlapping workers register before the pump runs, then apply in receivedAt order. */
  private runInArrivalOrder(lane: string, at: number, id: string, run: () => Promise<void>): Promise<void> {
    const entries = this.lanes.get(lane) ?? [];
    let resolve: () => void = () => undefined;
    let reject: (error: unknown) => void = () => undefined;
    const done = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    entries.push({ at, id, run, resolve, reject });
    entries.sort((left, right) => left.at - right.at || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    this.lanes.set(lane, entries);
    this.schedulePump(lane);
    return done;
  }

  private schedulePump(lane: string): void {
    if (this.pumping.has(lane)) {
      this.pumpAgain.add(lane);
      return;
    }
    if (this.pumpScheduled.has(lane)) return;
    this.pumpScheduled.add(lane);
    setTimeout(() => {
      this.pumpScheduled.delete(lane);
      void this.pump(lane);
    }, 0);
  }

  private async pump(lane: string): Promise<void> {
    if (this.pumping.has(lane)) {
      this.pumpAgain.add(lane);
      return;
    }
    this.pumping.add(lane);
    try {
      for (;;) {
        const entries = this.lanes.get(lane);
        if (!entries?.length) {
          this.lanes.delete(lane);
          break;
        }
        const next = entries.shift();
        if (!next) break;
        try {
          await next.run();
          next.resolve();
        } catch (error) {
          next.reject(error);
        }
      }
    } finally {
      this.pumping.delete(lane);
      if (this.pumpAgain.delete(lane) || (this.lanes.get(lane)?.length ?? 0) > 0) {
        void this.pump(lane);
      }
    }
  }
}

@Injectable()
export class PrismaWebhookStore implements WebhookEventStore {
  constructor(private readonly prisma: PrismaService) {}

  async insertMany(rows: NewWebhookRow[]): Promise<void> {
    const receivedAt = Date.now();
    await this.prisma.webhookEvent.createMany({
      data: rows.map((row, index) => ({
        provider: "whatsapp",
        dedupeKey: row.dedupeKey,
        payload: row.payload as unknown as Prisma.InputJsonValue,
        status: "pending",
        lane: leadLane(row.payload.event),
        receivedAt: new Date(receivedAt + index),
      })),
      skipDuplicates: true,
    });
  }

  async insertPaddle(row: NewPaddleRow): Promise<void> {
    await this.prisma.webhookEvent.createMany({
      data: [
        {
          provider: "paddle",
          dedupeKey: row.dedupeKey,
          payload: row.payload as unknown as Prisma.InputJsonValue,
          status: "pending",
          lane: row.lane,
        },
      ],
      skipDuplicates: true,
    });
  }

  async listByDedupeKeys(keys: string[]): Promise<Array<Pick<WebhookEventRow, "id" | "dedupeKey" | "status">>> {
    const rows = await this.prisma.webhookEvent.findMany({
      where: { dedupeKey: { in: keys } },
      select: { id: true, dedupeKey: true, status: true },
    });
    return rows.map((row) => ({ id: row.id, dedupeKey: row.dedupeKey, status: asStatus(row.status) }));
  }

  async findById(id: string): Promise<WebhookEventRow | null> {
    const row = await this.prisma.webhookEvent.findUnique({ where: { id } });
    return row ? toRow(row) : null;
  }

  async transition(id: string, from: WebhookStatus[], patch: TransitionPatch): Promise<WebhookEventRow | null> {
    const data: Prisma.WebhookEventUpdateManyMutationInput = {};
    if (patch.status) data.status = patch.status;
    if (patch.incrementAttempts) data.attempts = { increment: 1 };
    else if (patch.attempts !== undefined) data.attempts = patch.attempts;
    if (patch.lastError !== undefined) data.lastError = patch.lastError;
    if (patch.processedAt !== undefined) data.processedAt = patch.processedAt;
    if (patch.nextAttemptAt) data.nextAttemptAt = patch.nextAttemptAt;
    if (patch.workspaceId !== undefined) data.workspaceId = patch.workspaceId;
    if (patch.lane !== undefined) data.lane = patch.lane;
    const where: Prisma.WebhookEventWhereInput = { id, status: { in: from } };
    if (patch.expectedNextAttemptAt) where.nextAttemptAt = patch.expectedNextAttemptAt;
    const result = await this.prisma.webhookEvent.updateMany({ where, data });
    if (result.count !== 1) return null;
    return this.findById(id);
  }

  async listStale(cutoff: Date, limit: number): Promise<Array<Pick<WebhookEventRow, "id" | "status" | "nextAttemptAt">>> {
    const rows = await this.prisma.webhookEvent.findMany({
      where: { status: { in: ["pending", "processing"] }, nextAttemptAt: { lt: cutoff } },
      orderBy: { nextAttemptAt: "asc" },
      take: limit,
      select: { id: true, status: true, nextAttemptAt: true },
    });
    return rows.map((row) => ({ id: row.id, status: asStatus(row.status), nextAttemptAt: row.nextAttemptAt }));
  }

  async earlierOpen(lane: string, receivedAt: Date, id: string): Promise<{ id: string } | null> {
    if (!lane) return null;
    return this.prisma.webhookEvent.findFirst({
      where: {
        lane,
        id: { not: id },
        status: { in: ["pending", "processing", "failed"] },
        OR: [{ receivedAt: { lt: receivedAt } }, { receivedAt, id: { lt: id } }],
      },
      orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
      select: { id: true },
    });
  }

  async nextReady(lane: string, now: Date): Promise<string | null> {
    if (!lane) return null;
    const head = await this.prisma.webhookEvent.findFirst({
      where: { lane, status: { in: ["pending", "processing", "failed"] } },
      orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
      select: { id: true, status: true, nextAttemptAt: true },
    });
    if (!head) return null;
    if (head.status === "processing") return null;
    if (head.status === "failed" && head.nextAttemptAt.getTime() > now.getTime()) return null;
    if (head.status === "pending" || head.status === "failed") return head.id;
    return null;
  }

  async listOpen(limit: number): Promise<Array<{ id: string; status: WebhookStatus; nextAttemptAt: Date }>> {
    const rows = await this.prisma.webhookEvent.findMany({
      where: { status: { in: ["pending", "processing"] } },
      orderBy: { receivedAt: "asc" },
      take: limit,
      select: { id: true, status: true, nextAttemptAt: true },
    });
    return rows.map((row) => ({ id: row.id, status: asStatus(row.status), nextAttemptAt: row.nextAttemptAt }));
  }

  async listDueFailed(now: Date, limit: number): Promise<string[]> {
    const rows = await this.prisma.webhookEvent.findMany({
      where: { status: "failed", nextAttemptAt: { lte: now } },
      orderBy: { nextAttemptAt: "asc" },
      take: limit,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async listUnresolved(limit: number): Promise<WebhookEventSummary[]> {
    const rows = await this.prisma.webhookEvent.findMany({
      where: { status: { in: ["failed", "dead"] } },
      orderBy: { receivedAt: "desc" },
      take: limit,
      select: {
        id: true,
        provider: true,
        workspaceId: true,
        status: true,
        attempts: true,
        lastError: true,
        receivedAt: true,
        processedAt: true,
        nextAttemptAt: true,
      },
    });
    return rows.map((row) => ({
      id: row.id,
      provider: row.provider,
      workspaceId: row.workspaceId,
      status: asStatus(row.status),
      attempts: row.attempts,
      lastError: row.lastError,
      receivedAt: row.receivedAt,
      processedAt: row.processedAt,
      nextAttemptAt: row.nextAttemptAt,
    }));
  }
}

function toRow(row: {
  id: string;
  provider: string;
  dedupeKey: string;
  workspaceId: string | null;
  payload: Prisma.JsonValue;
  status: string;
  attempts: number;
  lastError: string | null;
  receivedAt: Date;
  processedAt: Date | null;
  nextAttemptAt: Date;
  lane?: string | null;
}): WebhookEventRow {
  return {
    id: row.id,
    provider: row.provider,
    dedupeKey: row.dedupeKey,
    workspaceId: row.workspaceId,
    payload: readPayload(row.payload),
    status: asStatus(row.status),
    attempts: row.attempts,
    lastError: row.lastError,
    receivedAt: row.receivedAt,
    processedAt: row.processedAt,
    nextAttemptAt: row.nextAttemptAt,
    lane: row.lane ?? "",
  };
}

function readPayload(value: unknown): WebhookPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Webhook payload is not an object");
  const paddle = value as { provider?: unknown; paddle?: PaddleEvent };
  if (paddle.provider === "paddle") {
    const event = paddle.paddle;
    if (!event || typeof event !== "object" || typeof event.eventId !== "string" || typeof event.eventType !== "string" || !event.data) {
      throw new Error("Paddle payload is missing an event");
    }
    return { provider: "paddle", paddle: event };
  }
  const record = value as { slug?: unknown; event?: WebhookEvent };
  if (!record.event || typeof record.event !== "object" || !("kind" in record.event)) {
    throw new Error("Webhook payload is missing an event");
  }
  return { slug: typeof record.slug === "string" ? record.slug : null, event: record.event };
}

function asStatus(value: string): WebhookStatus {
  if (value === "pending" || value === "processing" || value === "done" || value === "failed" || value === "dead") return value;
  return "failed";
}

function dedupeKeyFor(event: WebhookEvent): string {
  if (event.kind === "message" && event.waMessageId) return event.waMessageId;
  if (event.kind === "status" && event.waMessageId) return `status:${event.waMessageId}:${event.status}`;
  if (event.kind === "echo" && event.waMessageId) return `echo:${event.waMessageId}`;
  if (event.kind === "history") return `history:${digest(event)}`;
  if (event.kind === "state_sync") return `sync:${digest(event)}`;
  const key = `hash:${digest(event)}`;
  inboxLog.warn(`Webhook event has no Meta id; using dedupe key ${key}`);
  return key;
}

/** Paddle events for one subscription (or customer) apply in arrival order, like one lead's messages. */
export function laneFor(payload: WebhookPayload): string {
  if ("paddle" in payload) {
    const facts = paddleFacts(payload.paddle);
    return `paddle:${facts.subscriptionId ?? facts.customerId ?? payload.paddle.eventId}`;
  }
  return leadLane(payload.event);
}

export function leadLane(event: WebhookEvent): string {
  if (event.kind === "message") return `lead:${event.from || event.waMessageId || "message"}`;
  if (event.kind === "echo") return `lead:${event.to || event.from || event.waMessageId || "echo"}`;
  if (event.kind === "status") return `lead:${event.recipient || event.waMessageId || "status"}`;
  if (event.kind === "history") return `history:${event.phoneNumberId || "history"}`;
  return `sync:${event.phoneNumberId || "sync"}`;
}

/**
 * Stable int4 pair for a lead lane. The inbox no longer holds pg_advisory_xact_lock
 * across the send: that transaction kept a second pool connection for up to 120s.
 */
export function advisoryKeys(key: string): [number, number] {
  const hash = createHash("sha256").update(`sabbaq-lead:${key}`).digest();
  return [hash.readInt32BE(0), hash.readInt32BE(4)];
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "error";
}

function positiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw || !raw.trim()) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function schemaName(raw: string | undefined): string {
  const name = (raw ?? "").trim();
  if (!name) return "pgboss";
  return SCHEMA_NAME.test(name) ? name : "pgboss";
}
