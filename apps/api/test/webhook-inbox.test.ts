import { NotFoundException } from "@nestjs/common";
import { shouldApplyStatus } from "@sabbaq/core";
import { afterEach, describe, expect, it } from "vitest";
import { DeskController } from "../src/modules/desk/desk.controller";
import type { DeskService } from "../src/modules/desk/desk.service";
import { withPrismaPoolLimit } from "../src/modules/common/prisma.service";
import {
  LAST_ERROR_LIMIT,
  WebhookInbox,
  isWaMessageUnique,
  leadLane,
  retryDelayMs,
  webhookRows,
  type NewPaddleRow,
  type NewWebhookRow,
  type TransitionPatch,
  type WebhookDesk,
  type WebhookEventRow,
  type WebhookEventStore,
  type WebhookEventSummary,
  type WebhookStatus,
} from "../src/modules/whatsapp/webhook-inbox";
import {
  SCHEDULER_EXPIRE_SECONDS,
  SCHEDULER_INTERVAL_SECONDS,
  SCHEDULER_QUEUE,
  SCHEDULER_SEND_AFTER_SECONDS,
  VIEWING_REMINDER_QUEUE,
  WEBHOOK_QUEUE,
  WEBHOOK_QUEUE_PREVIOUS,
  WebhookJobs,
  schedulerTickTimes,
  type BossHandle,
  type BossStartOptions,
  type WebhookWorkOptions,
} from "../src/modules/whatsapp/webhook-jobs";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const limits = { maxAttempts: 5, staleMinutes: 5, retrySeconds: 2, schema: "pgboss" };

describe("prisma pool limit", () => {
  it("adds connection_limit to DATABASE_URL when the parameter is absent", () => {
    expect(withPrismaPoolLimit("postgres://db.example/sabbaq")).toBe("postgres://db.example/sabbaq?connection_limit=10");
    expect(withPrismaPoolLimit("postgres://db.example/sabbaq?schema=public")).toBe(
      "postgres://db.example/sabbaq?schema=public&connection_limit=10",
    );
    expect(withPrismaPoolLimit("postgres://db.example/sabbaq?connection_limit=4")).toBe(
      "postgres://db.example/sabbaq?connection_limit=4",
    );
  });
});

describe("webhook rows", () => {
  it("uses the Meta message id and status:<id>:<status>, and drops a duplicate in the same body", () => {
    const rows = webhookRows(payload(["wamid.1", "wamid.1"], [{ id: "wamid.out", status: "sent" }]), "north");
    expect(rows.map((row) => row.dedupeKey)).toEqual(["wamid.1", "status:wamid.out:sent"]);
    expect(rows[0]?.payload.slug).toBe("north");
    expect(rows[0]?.payload.event.kind).toBe("message");
  });

  it("keeps an event that has no Meta id under a hash key", () => {
    const rows = webhookRows(payload([""]));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.dedupeKey.startsWith("hash:")).toBe(true);
  });
});

describe("durable webhook inbox", () => {
  it("stores one row for a duplicate delivery and replies once", async () => {
    const store = new MemoryWebhookStore();
    const seen = new Set<string>();
    let replies = 0;
    const desk = deskOf({
      inboundAlreadyStored: async (id) => seen.has(id),
      ingest: async (input) => {
        seen.add(input.waMessageId ?? "");
        replies += 1;
      },
    });
    const inbox = new WebhookInbox(store, desk, limits);
    const body = payload(["wamid.dup"]);
    const first = await inbox.stage(body, "north");
    const second = await inbox.stage(body, "north");
    expect(store.rows).toHaveLength(1);
    expect(second).toEqual(first);
    await inbox.process(first[0]!);
    await inbox.process(first[0]!);
    expect(replies).toBe(1);
    expect(store.rows[0]?.status).toBe("done");
    expect(store.rows[0]?.workspaceId).toBe("ws-north");
  });

  it("recovers a crash between insert and processing", async () => {
    const store = new MemoryWebhookStore();
    let replies = 0;
    const inbox = new WebhookInbox(store, deskOf({ ingest: async () => { replies += 1; } }), limits);
    const ids = await inbox.stage(payload(["wamid.crash"]));
    expect(replies).toBe(0);
    expect(store.rows[0]?.status).toBe("pending");
    store.rows[0]!.nextAttemptAt = new Date(Date.now() - 10 * 60_000);
    const recovered = await inbox.sweep();
    expect(recovered).toEqual(ids);
    await inbox.process(recovered[0]!);
    expect(replies).toBe(1);
    expect(store.rows[0]?.status).toBe("done");
  });

  it("adopts pending rows and only stale processing rows", async () => {
    const store = new MemoryWebhookStore();
    const inbox = new WebhookInbox(store, deskOf({}), limits);
    const [freshId] = await inbox.stage(payload(["wamid.fresh"]));
    const [staleId] = await inbox.stage(payload(["wamid.stale"]));
    const [pendingId] = await inbox.stage(payload(["wamid.pending"]));
    const [boundaryId] = await inbox.stage(payload(["wamid.boundary"]));
    const now = new Date();
    store.rows[0]!.status = "processing";
    store.rows[0]!.nextAttemptAt = now;
    store.rows[1]!.status = "processing";
    store.rows[1]!.nextAttemptAt = new Date(now.getTime() - 10 * 60_000);
    store.rows[3]!.status = "processing";
    store.rows[3]!.nextAttemptAt = new Date(now.getTime() - limits.staleMinutes * 60_000);
    const ids = await inbox.adopt(now);
    expect(ids).not.toContain(freshId);
    expect(ids).not.toContain(boundaryId);
    expect(store.rows[0]?.status).toBe("processing");
    expect(store.rows[3]?.status).toBe("processing");
    expect(ids).toContain(staleId);
    expect(store.rows[1]?.status).toBe("pending");
    expect(ids).toContain(pendingId);
    expect(store.rows[2]?.status).toBe("pending");
  });

  it("recovers a row left in processing", async () => {
    const store = new MemoryWebhookStore();
    const seen = new Set<string>();
    let replies = 0;
    const inbox = new WebhookInbox(
      store,
      deskOf({
        inboundAlreadyStored: async (id) => seen.has(id),
        ingest: async (input) => {
          seen.add(input.waMessageId ?? "");
          replies += 1;
        },
      }),
      limits,
    );
    const ids = await inbox.stage(payload(["wamid.mid"]));
    await inbox.process(ids[0]!);
    expect(replies).toBe(1);
    store.rows[0]!.status = "processing";
    store.rows[0]!.processedAt = null;
    store.rows[0]!.nextAttemptAt = new Date(Date.now() - 10 * 60_000);
    const recovered = await inbox.sweep();
    expect(recovered).toEqual(ids);
    await inbox.process(recovered[0]!);
    expect(replies).toBe(1);
    expect(store.rows[0]?.status).toBe("done");
  });

  it("retries a processing error and then marks the event dead", async () => {
    const store = new MemoryWebhookStore();
    const inbox = new WebhookInbox(store, deskOf({ ingest: async () => { throw new Error("db exploded"); } }), limits);
    const [id] = await inbox.stage(payload(["wamid.err"]));
    const start = Date.now();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(inbox.process(id!, new Date(start + attempt))).rejects.toThrow("db exploded");
      expect(store.rows[0]?.status).toBe("failed");
    }
    expect(store.rows[0]?.nextAttemptAt.getTime()).toBe(start + 3 + retryDelayMs(4, 2));
    await inbox.process(id!, new Date(start + 4));
    expect(store.rows[0]?.status).toBe("dead");
    expect(store.rows[0]?.attempts).toBe(5);
    expect(store.rows[0]?.lastError).toBe("db exploded");
    await inbox.process(id!, new Date(start + 5));
    expect(store.rows[0]?.attempts).toBe(5);
  });

  it("alerts when a stored inbound will not be replied to again", async () => {
    const store = new MemoryWebhookStore();
    let alerts = 0;
    let ingested = 0;
    const inbox = new WebhookInbox(
      store,
      deskOf({
        inboundAlreadyStored: async () => true,
        alertUnrepliedInbound: async () => {
          alerts += 1;
        },
        ingest: async () => {
          ingested += 1;
        },
      }),
      limits,
    );
    const [id] = await inbox.stage(payload(["wamid.kept"]));
    await inbox.process(id!);
    expect(alerts).toBe(1);
    expect(ingested).toBe(0);
    expect(store.rows[0]?.status).toBe("done");
  });

  it("treats a Message.waMessageId unique violation as already handled", async () => {
    const store = new MemoryWebhookStore();
    const inbox = new WebhookInbox(
      store,
      deskOf({
        ingest: async () => {
          const error = new Error("unique") as Error & { code: string; meta: { target: string[] } };
          error.code = "P2002";
          error.meta = { target: ["waMessageId"] };
          throw error;
        },
      }),
      limits,
    );
    const [id] = await inbox.stage(payload(["wamid.unique"]));
    await inbox.process(id!);
    expect(store.rows[0]?.status).toBe("done");
    expect(store.rows[0]?.attempts).toBe(1);
    expect(isWaMessageUnique({ code: "P2002", meta: { target: ["conversationId"] } })).toBe(false);
  });

  it("truncates lastError and does not keep a stack", async () => {
    const store = new MemoryWebhookStore();
    const inbox = new WebhookInbox(
      store,
      deskOf({ ingest: async () => { throw new Error("x".repeat(800)); } }),
      limits,
    );
    const [id] = await inbox.stage(payload(["wamid.long"]));
    await expect(inbox.process(id!)).rejects.toThrow();
    expect(store.rows[0]?.lastError).toHaveLength(LAST_ERROR_LIMIT);
    expect(store.rows[0]?.lastError).not.toContain("\n");
  });

  it("applies statuses idempotently for one message id", async () => {
    const store = new MemoryWebhookStore();
    const current = new Map<string, string>();
    const inbox = new WebhookInbox(
      store,
      deskOf({
        applyStatus: async (event) => {
          const previous = current.get(event.waMessageId) ?? "";
          if (shouldApplyStatus(previous, event.status)) current.set(event.waMessageId, event.status);
        },
      }),
      limits,
    );
    const body = payload([], [
      { id: "wamid.out", status: "read" },
      { id: "wamid.out", status: "sent" },
    ]);
    const ids = await inbox.stage(body);
    expect(store.rows.map((row) => row.dedupeKey).sort()).toEqual(["status:wamid.out:read", "status:wamid.out:sent"]);
    const read = store.rows.find((row) => row.dedupeKey.endsWith(":read"))!;
    const sent = store.rows.find((row) => row.dedupeKey.endsWith(":sent"))!;
    await inbox.process(read.id);
    await inbox.process(sent.id);
    expect(current.get("wamid.out")).toBe("read");

    current.clear();
    const again = new MemoryWebhookStore();
    const second = new WebhookInbox(again, deskOf({
      applyStatus: async (event) => {
        const previous = current.get(event.waMessageId) ?? "";
        if (shouldApplyStatus(previous, event.status)) current.set(event.waMessageId, event.status);
      },
    }), limits);
    const ordered = await second.stage(payload([], [
      { id: "wamid.out", status: "sent" },
      { id: "wamid.out", status: "delivered" },
    ]));
    await second.process(ordered[0]!);
    await second.process(ordered[1]!);
    expect(current.get("wamid.out")).toBe("delivered");
    expect(ids).toHaveLength(2);
  });

  it("marks an unknown phone number done without ingesting", async () => {
    const store = new MemoryWebhookStore();
    let replies = 0;
    const inbox = new WebhookInbox(
      store,
      deskOf({
        workspaceForWebhook: async () => null,
        ingest: async () => { replies += 1; },
      }),
      limits,
    );
    const [id] = await inbox.stage(payload(["wamid.unknown"]));
    await inbox.process(id!);
    expect(replies).toBe(0);
    expect(store.rows[0]?.status).toBe("done");
  });

  it("lists failed and dead events without payloads and retries one", async () => {
    const store = new MemoryWebhookStore();
    const inbox = new WebhookInbox(store, deskOf({ ingest: async () => { throw new Error("nope"); } }), limits);
    const [id] = await inbox.stage(payload(["wamid.dead"]));
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await inbox.process(id!).catch(() => undefined);
    }
    await inbox.process(id!);
    const listed = await inbox.list();
    expect(listed.events).toHaveLength(1);
    expect(listed.events[0]).toMatchObject({ id, workspaceId: "ws-north", status: "dead", attempts: 5, lastError: "nope" });
    expect(listed.events[0]).not.toHaveProperty("payload");
    expect(listed.events[0]).not.toHaveProperty("dedupeKey");
    expect(await inbox.retry(id!)).toBe(id);
    expect(store.rows[0]?.status).toBe("pending");
    expect(store.rows[0]?.attempts).toBe(0);
    await expect(inbox.retry("missing")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("runs two events for the same lead in arrival order when different workers fetch them", async () => {
    const store = new MemoryWebhookStore();
    const order: string[] = [];
    const inbox = new WebhookInbox(
      store,
      deskOf({
        ingest: async (input) => {
          order.push(input.waMessageId ?? "");
        },
      }),
      limits,
    );
    const [earlier, later] = await inbox.stage(payload(["wamid.first", "wamid.second"]));
    await Promise.all([inbox.process(later!), inbox.process(earlier!)]);
    expect(order).toEqual(["wamid.first", "wamid.second"]);
    expect(store.rows.every((row) => row.status === "done")).toBe(true);
  });

  it("does not fail or block another lead when one event throws", async () => {
    const store = new MemoryWebhookStore();
    const inbox = new WebhookInbox(
      store,
      deskOf({
        ingest: async (input) => {
          if (input.phone.endsWith("111")) throw new Error("lead exploded");
        },
      }),
      limits,
    );
    const [bad] = await inbox.stage(payload(["wamid.bad"], [], "971500000111"));
    const [good] = await inbox.stage(payload(["wamid.good"], [], "971500000222"));
    const [failed, ok] = await Promise.allSettled([inbox.process(bad!), inbox.process(good!)]);
    expect(failed.status).toBe("rejected");
    expect(ok.status).toBe("fulfilled");
    expect(store.rows.find((row) => row.dedupeKey === "wamid.bad")?.status).toBe("failed");
    expect(store.rows.find((row) => row.dedupeKey === "wamid.good")?.status).toBe("done");
  });

  it("holds a lead's later message until the earlier failure is done or dead", async () => {
    const store = new MemoryWebhookStore();
    let fail = true;
    const applied: string[] = [];
    const inbox = new WebhookInbox(
      store,
      deskOf({
        ingest: async (input) => {
          if (input.waMessageId === "wamid.m1" && fail) throw new Error("boom");
          applied.push(input.waMessageId ?? "");
        },
      }),
      limits,
    );
    const [first, second] = await inbox.stage(payload(["wamid.m1", "wamid.m2"]));
    await expect(inbox.process(first!)).rejects.toThrow("boom");
    const held = await inbox.process(second!);
    expect(held.deferred).toBe(true);
    expect(applied).toEqual([]);
    expect(store.rows.find((row) => row.id === second)?.status).toBe("pending");
    fail = false;
    await inbox.process(first!);
    await inbox.process(second!);
    expect(applied).toEqual(["wamid.m1", "wamid.m2"]);
    expect(store.rows.every((row) => row.status === "done")).toBe(true);
  });

  it("lets a lead's later message proceed after the earlier one is dead", async () => {
    const store = new MemoryWebhookStore();
    const applied: string[] = [];
    const inbox = new WebhookInbox(
      store,
      deskOf({
        ingest: async (input) => {
          if (input.waMessageId === "wamid.m1") throw new Error("boom");
          applied.push(input.waMessageId ?? "");
        },
      }),
      { ...limits, maxAttempts: 1 },
    );
    const [first, second] = await inbox.stage(payload(["wamid.m1", "wamid.m2"]));
    const dead = await inbox.process(first!);
    expect(store.rows.find((row) => row.id === first)?.status).toBe("dead");
    expect(dead.wake).toBe(second);
    await inbox.process(second!);
    expect(applied).toEqual(["wamid.m2"]);
    expect(store.rows.find((row) => row.id === second)?.status).toBe("done");
  });
});

describe("webhook controller", () => {
  it("returns 500 when the inbox insert fails and does not reply 200", async () => {
    const calls: string[] = [];
    const inbox = {
      stage: async () => {
        calls.push("insert");
        throw new Error("connection refused");
      },
    } as unknown as WebhookInbox;
    const jobs = { enqueue: async () => { calls.push("enqueue"); } } as unknown as WebhookJobs;
    const controller = controllerOf(inbox, jobs);
    const res = mockRes(calls);
    await receive(controller, payload(["wamid.1"]), res);
    expect(calls).toEqual(["insert", "status:500", "json"]);
    expect(res.body).toEqual({ ok: false });
  });

  it("inserts before 200 and enqueues after", async () => {
    const calls: string[] = [];
    const inbox = {
      stage: async () => {
        calls.push("insert");
        return ["evt-1"];
      },
    } as unknown as WebhookInbox;
    const jobs = { enqueue: async (ids: string[]) => { calls.push(`enqueue:${ids.join(",")}`); } } as unknown as WebhookJobs;
    const controller = controllerOf(inbox, jobs);
    const res = mockRes(calls);
    await receive(controller, payload(["wamid.1"]), res);
    expect(calls).toEqual(["insert", "status:200", "json", "enqueue:evt-1"]);
  });

  it("does not insert when the signature check fails", async () => {
    let staged = 0;
    const inbox = { stage: async () => { staged += 1; return []; } } as unknown as WebhookInbox;
    const controller = new DeskController(
      {} as DeskService,
      { signatureOk: () => false } as unknown as WhatsAppService,
      undefined,
      undefined,
      undefined,
      inbox,
    );
    const res = mockRes();
    await receive(controller, payload(["wamid.1"]), res);
    expect(staged).toBe(0);
    expect(res.state.status).toBe(401);
  });
});

describe("pg-boss schedules", () => {
  const previous = process.env.SCHEDULER_ENABLED;
  const previousUrl = process.env.DATABASE_URL;

  afterEach(() => {
    if (previous === undefined) delete process.env.SCHEDULER_ENABLED;
    else process.env.SCHEDULER_ENABLED = previous;
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
  });

  it("does not publish the SLA schedule when the flag is false, and still works the webhook queue", async () => {
    process.env.SCHEDULER_ENABLED = "false";
    process.env.DATABASE_URL = "postgres://example";
    const started = await boot();
    expect(started.options.schedule).toBe(true);
    expect(started.boss.sent).toEqual([]);
    expect(started.boss.workers).toContain(WEBHOOK_QUEUE);
    expect(started.boss.workers).toContain(SCHEDULER_QUEUE);
    expect(started.boss.workOptions.get(WEBHOOK_QUEUE)).toMatchObject({
      batchSize: 1,
      localConcurrency: 5,
      pollingIntervalSeconds: 0.5,
    });
    expect(started.boss.workers).not.toContain(WEBHOOK_QUEUE_PREVIOUS);
    expect(started.boss.deletedQueues).not.toContain(WEBHOOK_QUEUE_PREVIOUS);
    expect(started.boss.deletedQueued).toContain(WEBHOOK_QUEUE_PREVIOUS);
    expect(started.boss.deletedStored).toContain(WEBHOOK_QUEUE_PREVIOUS);
    expect(started.boss.deletedStored).toContain(SCHEDULER_QUEUE);
    expect(started.boss.queues.get(WEBHOOK_QUEUE)).toMatchObject({ policy: "key_strict_fifo" });
    expect(started.boss.queues.get(SCHEDULER_QUEUE)).toMatchObject({ expireInSeconds: SCHEDULER_EXPIRE_SECONDS });
    await started.jobs.onModuleDestroy();
    expect(started.boss.stopped).toBe(true);
  });

  it("arms a 15 second scheduler tick when the flag is unset", async () => {
    delete process.env.SCHEDULER_ENABLED;
    process.env.DATABASE_URL = "postgres://example";
    const started = await boot();
    expect(started.options.schedule).toBe(true);
    expect(started.boss.sent).toEqual([
      `${SCHEDULER_QUEUE} scheduler-tick ${SCHEDULER_SEND_AFTER_SECONDS}`,
    ]);
    expect(started.boss.schedules).toEqual(expect.arrayContaining([
      "admin-rollup 5 0 * * * Asia/Dubai",
      "weekly-report 0 9 * * 1 Asia/Dubai",
    ]));
    expect(started.boss.workers).toContain("weekly-report");
    expect(started.boss.unscheduled).toEqual([SCHEDULER_QUEUE]);
    expect(started.boss.deletedQueued).toContain(SCHEDULER_QUEUE);
    expect(started.boss.deletedStored).toContain(SCHEDULER_QUEUE);
    expect(started.boss.queues.get(WEBHOOK_QUEUE)).toMatchObject({ retryLimit: 4, retryBackoff: true, retryDelay: 2 });
    expect(started.boss.queues.get(SCHEDULER_QUEUE)).toMatchObject({
      expireInSeconds: SCHEDULER_EXPIRE_SECONDS,
      policy: "stately",
    });
    await started.jobs.onModuleDestroy();
  });

  it("uses one singleton key per stored viewing time", async () => {
    delete process.env.SCHEDULER_ENABLED;
    process.env.DATABASE_URL = "postgres://example";
    const started = await boot();
    const startsAt = "2026-10-12T11:00:00+04:00";
    const at = new Date(Date.now() + 86_400_000);
    await started.jobs.scheduleViewingReminder("conv-1", startsAt, at);
    await started.jobs.scheduleViewingReminder("conv-1", startsAt, at);
    const queued = started.boss.sent.filter((line) => line.startsWith(VIEWING_REMINDER_QUEUE));
    expect(queued).toHaveLength(2);
    expect(queued[0]).toContain(`viewing:conv-1:${startsAt}`);
    expect(queued[1]).toContain(`viewing:conv-1:${startsAt}`);
    expect(started.boss.queues.get(VIEWING_REMINDER_QUEUE)).toMatchObject({ policy: "exclusive" });
    expect(started.boss.workers).toContain(VIEWING_REMINDER_QUEUE);
    await started.jobs.onModuleDestroy();
  });

  it("retries a CRM webhook with backoff", async () => {
    delete process.env.SCHEDULER_ENABLED;
    process.env.DATABASE_URL = "postgres://example";
    const started = await boot();
    expect(started.boss.queues.get("crm-webhook")).toMatchObject({
      retryLimit: 5,
      retryDelay: 60,
      retryBackoff: true,
      expireInSeconds: 300,
    });
    expect(started.boss.workers).toContain("crm-webhook");
    await started.jobs.enqueueCrm("del-1");
    expect(started.boss.sent.some((line) => line.includes("crm-webhook") && line.includes("crm:del-1"))).toBe(true);
    await started.jobs.onModuleDestroy();
  });

  it("keeps the effective tick cadence at about 15s", () => {
    expect(SCHEDULER_INTERVAL_SECONDS).toBe(15);
    expect(SCHEDULER_SEND_AFTER_SECONDS).toBeLessThan(SCHEDULER_INTERVAL_SECONDS);
    const gaps = gapsOf(schedulerTickTimes(6));
    expect(gaps).toEqual([15, 15, 15, 15, 15]);
    const dropped = gapsOf(schedulerTickTimes(6, SCHEDULER_INTERVAL_SECONDS, SCHEDULER_INTERVAL_SECONDS));
    expect(dropped).toEqual([30, 30]);
  });

  it("stays up when pg-boss start fails and retries in the background", async () => {
    process.env.DATABASE_URL = "postgres://example";
    let starts = 0;
    const boss = fakeBoss();
    const original = boss.start.bind(boss);
    boss.start = async () => {
      starts += 1;
      if (starts === 1) throw new Error("connection refused");
      return original();
    };
    const jobs = new WebhookJobs(inboxStub(), { runSchedulerTick: async () => undefined } as unknown as DeskService, () => boss);
    await jobs.onModuleInit();
    expect(starts).toBe(1);
    await expect(jobs.enqueue(["evt-1"])).rejects.toThrow("Webhook queue is not running");
    await new Promise((resolve) => setTimeout(resolve, 5_200));
    expect(starts).toBe(2);
    expect(boss.workers).toContain(WEBHOOK_QUEUE);
    await jobs.onModuleDestroy();
  });

  it("adopts pending rows onto the new queue and completes a failing job", async () => {
    process.env.SCHEDULER_ENABLED = "false";
    process.env.DATABASE_URL = "postgres://example";
    const seen: string[] = [];
    const inbox = {
      sweep: async () => [],
      adopt: async () => ["evt-old"],
      leadKey: async (id: string) => `lead:${id}`,
      retryAt: async () => new Date(Date.now() + 2_000),
      process: async (id: string) => {
        seen.push(id);
        if (id === "bad") throw new Error("db exploded");
        return { deferred: false, wake: id === "head" ? "next" : null };
      },
    } as unknown as WebhookInbox;
    const boss = fakeBoss();
    const jobs = new WebhookJobs(inbox, { runSchedulerTick: async () => undefined } as unknown as DeskService, () => boss);
    await jobs.onModuleInit();
    expect(boss.sent).toContain(`${WEBHOOK_QUEUE} lead:evt-old`);
    expect(boss.deletedQueues).not.toContain(WEBHOOK_QUEUE_PREVIOUS);
    const handler = boss.handlers.get(WEBHOOK_QUEUE);
    await expect(handler!([{ data: { id: "bad" } }])).resolves.toBeUndefined();
    await expect(handler!([{ data: { id: "head" } }])).resolves.toBeUndefined();
    expect(seen).toEqual(["bad", "head"]);
    expect(boss.sent.some((row) => row.startsWith(`${WEBHOOK_QUEUE} lead:bad `))).toBe(true);
    expect(boss.sent).toContain(`${WEBHOOK_QUEUE} lead:next`);
    await jobs.onModuleDestroy();
  });

  it("skips pg-boss when DATABASE_URL is unset", async () => {
    delete process.env.DATABASE_URL;
    let built = 0;
    const jobs = new WebhookJobs(inboxStub(), { runSchedulerTick: async () => undefined } as unknown as DeskService, () => {
      built += 1;
      return fakeBoss();
    });
    await jobs.onModuleInit();
    expect(built).toBe(0);
  });
});

function payload(messageIds: string[], statuses: Array<{ id: string; status: string }> = [], from = "971500000000") {
  return {
    entry: [
      {
        id: "waba-north",
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "pn-north" },
              messages: messageIds.map((id) => ({ from, id, text: { body: "Hi" }, timestamp: "1" })),
              statuses: statuses.map((row) => ({ id: row.id, status: row.status, recipient_id: "971500000000", timestamp: "2" })),
            },
          },
        ],
      },
    ],
  };
}

function deskOf(overrides: Partial<WebhookDesk> = {}): WebhookDesk {
  return {
    workspaceForWebhook: async (phoneNumberId, slug) => (phoneNumberId === "pn-north" && (!slug || slug === "north") ? "ws-north" : null),
    inboundAlreadyStored: async () => false,
    alertUnrepliedInbound: async () => undefined,
    ingest: async () => undefined,
    ingestEcho: async () => undefined,
    ingestHistory: async () => undefined,
    ingestStateSync: async () => undefined,
    applyStatus: async () => undefined,
    ...overrides,
  };
}

class MemoryWebhookStore implements WebhookEventStore {
  rows: WebhookEventRow[] = [];
  private next = 1;

  async insertMany(rows: NewWebhookRow[]): Promise<void> {
    for (const row of rows) {
      if (this.rows.some((stored) => stored.dedupeKey === row.dedupeKey)) continue;
      const now = new Date(Date.now() + this.next);
      this.rows.push({
        id: `evt-${this.next++}`,
        provider: "whatsapp",
        dedupeKey: row.dedupeKey,
        workspaceId: null,
        payload: row.payload,
        status: "pending",
        attempts: 0,
        lastError: null,
        receivedAt: now,
        processedAt: null,
        nextAttemptAt: now,
        lane: leadLane(row.payload.event),
      });
    }
  }

  async insertPaddle(row: NewPaddleRow): Promise<void> {
    if (this.rows.some((stored) => stored.dedupeKey === row.dedupeKey)) return;
    const now = new Date(Date.now() + this.next);
    this.rows.push({
      id: `evt-${this.next++}`,
      provider: "paddle",
      dedupeKey: row.dedupeKey,
      workspaceId: row.workspaceId,
      payload: row.payload,
      status: "pending",
      attempts: 0,
      lastError: null,
      receivedAt: now,
      processedAt: null,
      nextAttemptAt: now,
      lane: row.lane,
    });
  }

  async listByDedupeKeys(keys: string[]) {
    return this.rows.filter((row) => keys.includes(row.dedupeKey)).map((row) => ({ id: row.id, dedupeKey: row.dedupeKey, status: row.status }));
  }

  async findById(id: string) {
    return this.rows.find((row) => row.id === id) ?? null;
  }

  async transition(id: string, from: WebhookStatus[], patch: TransitionPatch) {
    const row = this.rows.find((item) => item.id === id);
    if (!row || !from.includes(row.status)) return null;
    if (patch.expectedNextAttemptAt && row.nextAttemptAt.getTime() !== patch.expectedNextAttemptAt.getTime()) return null;
    if (patch.status) row.status = patch.status;
    if (patch.incrementAttempts) row.attempts += 1;
    else if (patch.attempts !== undefined) row.attempts = patch.attempts;
    if (patch.lastError !== undefined) row.lastError = patch.lastError;
    if (patch.processedAt !== undefined) row.processedAt = patch.processedAt;
    if (patch.nextAttemptAt) row.nextAttemptAt = patch.nextAttemptAt;
    if (patch.workspaceId !== undefined) row.workspaceId = patch.workspaceId;
    if (patch.lane !== undefined) row.lane = patch.lane;
    return row;
  }

  async earlierOpen(lane: string, receivedAt: Date, id: string) {
    const match = this.rows
      .filter((row) => row.id !== id && row.lane === lane && (row.status === "pending" || row.status === "processing" || row.status === "failed"))
      .filter((row) => row.receivedAt.getTime() < receivedAt.getTime() || (row.receivedAt.getTime() === receivedAt.getTime() && row.id < id))
      .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || (a.id < b.id ? -1 : 1));
    const head = match[0];
    return head ? { id: head.id } : null;
  }

  async nextReady(lane: string, now: Date) {
    const open = this.rows
      .filter((row) => row.lane === lane && (row.status === "pending" || row.status === "processing" || row.status === "failed"))
      .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || (a.id < b.id ? -1 : 1));
    const head = open[0];
    if (!head) return null;
    if (head.status === "processing") return null;
    if (head.status === "failed" && head.nextAttemptAt.getTime() > now.getTime()) return null;
    return head.id;
  }

  async listOpen() {
    return this.rows
      .filter((row) => row.status === "pending" || row.status === "processing")
      .map((row) => ({ id: row.id, status: row.status, nextAttemptAt: row.nextAttemptAt }));
  }

  async listDueFailed(now: Date) {
    return this.rows
      .filter((row) => row.status === "failed" && row.nextAttemptAt.getTime() <= now.getTime())
      .map((row) => row.id);
  }

  async listStale(cutoff: Date) {
    return this.rows
      .filter((row) => (row.status === "pending" || row.status === "processing") && row.nextAttemptAt.getTime() < cutoff.getTime())
      .map((row) => ({ id: row.id, status: row.status, nextAttemptAt: row.nextAttemptAt }));
  }

  async listUnresolved(): Promise<WebhookEventSummary[]> {
    return this.rows
      .filter((row) => row.status === "failed" || row.status === "dead")
      .map((row) => ({
        id: row.id,
        provider: row.provider,
        workspaceId: row.workspaceId,
        status: row.status,
        attempts: row.attempts,
        lastError: row.lastError,
        receivedAt: row.receivedAt,
        processedAt: row.processedAt,
        nextAttemptAt: row.nextAttemptAt,
      }));
  }
}

function controllerOf(inbox: WebhookInbox, jobs?: WebhookJobs) {
  return new DeskController(
    {} as DeskService,
    { signatureOk: () => true } as unknown as WhatsAppService,
    undefined,
    undefined,
    undefined,
    inbox,
    jobs,
  );
}

function mockRes(calls: string[] = []) {
  const state = { status: 0 };
  let body: unknown;
  const res = {
    state,
    get body() {
      return body;
    },
    status(code: number) {
      state.status = code;
      calls.push(`status:${code}`);
      return res;
    },
    json(payload: unknown) {
      body = payload;
      calls.push("json");
      return res;
    },
    send(payload: unknown) {
      body = payload;
      calls.push("send");
      return res;
    },
    setHeader() {
      return res;
    },
  };
  return res;
}

async function receive(controller: DeskController, body: unknown, res: ReturnType<typeof mockRes>) {
  await (
    controller as unknown as {
      receiveWebhook: (req: { rawBody: Buffer; body: unknown; ip: string; header: () => undefined }, signature: string, response: typeof res) => Promise<void>;
    }
  ).receiveWebhook({ rawBody: Buffer.from("{}"), body, ip: "203.0.113.8", header: () => undefined }, "sha256=good", res);
}

function inboxStub() {
  return {
    sweep: async () => [],
    adopt: async () => [],
    process: async () => ({ deferred: false, wake: null }),
    retryAt: async () => null,
    leadKey: async () => "lead",
  } as unknown as WebhookInbox;
}

function fakeBoss(): BossHandle & {
  sent: string[];
  workers: string[];
  queues: Map<string, unknown>;
  workOptions: Map<string, WebhookWorkOptions>;
  unscheduled: string[];
  deletedQueues: string[];
  deletedQueued: string[];
  deletedStored: string[];
  handlers: Map<string, (jobs: Array<{ data?: { id?: string } }>) => Promise<void>>;
  schedules: string[];
  stopped: boolean;
} {
  const sent: string[] = [];
  const workers: string[] = [];
  const queues = new Map<string, unknown>();
  const workOptions = new Map<string, WebhookWorkOptions>();
  const unscheduled: string[] = [];
  const deletedQueues: string[] = [];
  const deletedQueued: string[] = [];
  const deletedStored: string[] = [];
  const handlers = new Map<string, (jobs: Array<{ data?: { id?: string } }>) => Promise<void>>();
  const schedules: string[] = [];
  const policies = new Map<string, string>();
  const boss = {
    sent,
    workers,
    queues,
    workOptions,
    unscheduled,
    deletedQueues,
    deletedQueued,
    deletedStored,
    handlers,
    schedules,
    stopped: false,
    on() {
      return undefined;
    },
    async start() {
      return undefined;
    },
    async createQueue(name: string, options?: Record<string, unknown>) {
      queues.set(name, options ?? {});
      if (typeof options?.policy === "string") policies.set(name, options.policy);
    },
    async updateQueue(name: string, options?: Record<string, unknown>) {
      queues.set(name, { ...(queues.get(name) as object), ...options });
    },
    async getQueue(name: string) {
      if (!queues.has(name)) return null;
      return { policy: policies.get(name) };
    },
    async deleteQueue(name: string) {
      deletedQueues.push(name);
      queues.delete(name);
      policies.delete(name);
    },
    async deleteQueuedJobs(name: string) {
      deletedQueued.push(name);
    },
    async deleteStoredJobs(name: string) {
      deletedStored.push(name);
    },
    async work(name: string, options: WebhookWorkOptions, handler: (jobs: Array<{ data?: { id?: string } }>) => Promise<void>) {
      workers.push(name);
      workOptions.set(name, options);
      handlers.set(name, handler);
      return name;
    },
    async send(name: string, _data: object | null, options?: { singletonKey?: string }) {
      sent.push(`${name} ${options?.singletonKey ?? ""}`);
      return "job";
    },
    async sendAfter(name: string, _data: object | null, options: { singletonKey?: string } | null, seconds: number) {
      sent.push(`${name} ${options?.singletonKey ?? ""} ${seconds}`);
      return "job";
    },
    async schedule(name: string, cron: string, _data: null, options: { tz: string }) {
      schedules.push(`${name} ${cron} ${options.tz}`);
    },
    async unschedule(name: string) {
      unscheduled.push(name);
    },
    async stop() {
      boss.stopped = true;
    },
  };
  return boss;
}

function gapsOf(times: number[]): number[] {
  return times.slice(1).map((time, index) => time - times[index]!);
}

async function boot() {
  let options: BossStartOptions = { connectionString: "", schema: "", schedule: false };
  const boss = fakeBoss();
  const jobs = new WebhookJobs(inboxStub(), { runSchedulerTick: async () => undefined } as unknown as DeskService, (next) => {
    options = next;
    return boss;
  });
  await jobs.onModuleInit();
  return { jobs, boss, options };
}
