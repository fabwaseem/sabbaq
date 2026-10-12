import { BadRequestException, HttpException, NotFoundException } from "@nestjs/common";
import { EMBEDDING_DIMS, MAX_INGEST_ATTEMPTS } from "@sabbaq/core";
import { afterEach, describe, expect, it } from "vitest";
import { EmbeddingError, parseVector, retryDelaySeconds, sha256, vectorLiteral } from "../src/modules/knowledge/knowledge-ingest";
import { memory, rejection } from "./knowledge-memory";

const previousMode = process.env.PRODUCT_MODE;

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

describe("knowledge ingest", () => {
  it("a note saved through the API ends ready with chunks, vectors, and a cost row without a conversation", async () => {
    const { db, ingest, calls, stored } = memory();
    const queued: string[] = [];
    ingest.attach(async (sourceId) => {
      queued.push(sourceId);
    });
    const note = await ingest.createNote("ws-1", { title: " Payment  plans ", text: "# 70/30\n\n70% during construction.\n\n# Fees\n\nDLD fee is 4%." });
    expect(note).toMatchObject({ kind: "note", status: "queued", title: "Payment plans", chunks: 0 });
    expect(queued).toEqual([note.id]);
    expect(await ingest.process(note.id, "ws-1")).toEqual({ status: "ready", chunks: 2, embedded: 2 });
    expect(calls).toEqual([["70/30\n70% during construction.", "Fees\nDLD fee is 4%."]]);
    expect(db.chunks.map((chunk) => chunk.text)).toEqual(["70/30\n70% during construction.", "Fees\nDLD fee is 4%."]);
    expect(db.chunks.every((chunk) => stored.has(String(chunk.id)))).toBe(true);
    expect(db.costs).toEqual([
      expect.objectContaining({ workspaceId: "ws-1", conversationId: null, kind: "embedding", model: "text-embedding-3-large", inputTokens: 20 }),
    ]);
    const [listed] = await ingest.list("ws-1");
    expect(listed).toMatchObject({ id: note.id, status: "ready", chunks: 2, text: "# 70/30\n\n70% during construction.\n\n# Fees\n\nDLD fee is 4%.", error: null });
  });

  it("saving the same text twice does not call the embeddings API the second time, and a shared chunk reuses its vector", async () => {
    const { db, ingest, calls } = memory();
    const note = await ingest.createNote("ws-1", { title: "Fees", text: "DLD fee is 4%." });
    await ingest.process(note.id, "ws-1");
    await ingest.updateNote("ws-1", note.id, { title: "Fees", text: "DLD fee is 4%." });
    expect(await ingest.process(note.id, "ws-1")).toEqual({ status: "skipped", reason: "unchanged" });
    expect(db.sources[0]?.status).toBe("ready");
    expect(calls).toHaveLength(1);

    await ingest.updateNote("ws-1", note.id, { title: "Fees", text: "DLD fee is 4%.\n\n## Agency\n\nAgency fee is 2%." });
    expect(await ingest.process(note.id, "ws-1")).toMatchObject({ status: "ready", chunks: 2, embedded: 1 });
    expect(calls[1]).toEqual(["Agency\nAgency fee is 2%."]);
    expect(db.documents.filter((doc) => doc.active).map((doc) => doc.version)).toEqual([2]);
    expect(db.chunks).toHaveLength(2);
  });

  it("the FAQ copy creates one source per workspace with answers, and its job indexes one chunk per answer", async () => {
    process.env.PRODUCT_MODE = "1";
    const { db, ingest } = memory();
    db.workspaces.push(
      { id: "ws-1", faqs: [{ label: "Viewings", answerEn: "Every day.", answerAr: "كل يوم.", keywords: [] }, { label: "Fees", answerEn: "4%.", answerAr: "", keywords: [] }] },
      { id: "ws-2", faqs: [] },
      { id: "ws-3", faqs: null },
    );
    expect(await ingest.migrateFaqs()).toBe(1);
    expect(await ingest.migrateFaqs()).toBe(0);
    expect(db.sources).toEqual([expect.objectContaining({ workspaceId: "ws-1", kind: "faq", status: "queued" })]);
    expect(await ingest.process(String(db.sources[0]!.id), "ws-1")).toMatchObject({ status: "ready", chunks: 2 });
    expect(db.chunks.map((chunk) => chunk.text)).toEqual(["Viewings\nEvery day.\n\nكل يوم.", "Fees\n4%."]);
    expect(db.chunks[0]?.meta).toMatchObject({ sourceId: db.sources[0]!.id, title: "FAQ", language: "mixed" });

    db.workspaces[0]!.faqs = [];
    await ingest.touchFaqs("ws-1");
    expect(await ingest.process(String(db.sources[0]!.id), "ws-1")).toMatchObject({ status: "ready", chunks: 0 });
    expect(db.chunks).toEqual([]);
    expect(await rejection(() => ingest.remove("ws-1", String(db.sources[0]!.id)))).toBeInstanceOf(BadRequestException);
  });

  it("FAQ saves only queue a source in product mode", async () => {
    const { db, ingest } = memory();
    await ingest.touchFaqs("ws-1");
    expect(db.sources).toEqual([]);
    process.env.PRODUCT_MODE = "1";
    await ingest.touchFaqs("ws-1");
    await ingest.touchFaqs("ws-1");
    expect(db.sources).toHaveLength(1);
  });

  it("a failed extract sets the error and the job does not spin", async () => {
    const { db, ingest, calls } = memory();
    db.sources.push({ id: "src-x", workspaceId: "ws-1", kind: "note", status: "queued", title: "Empty", config: { text: "   " }, contentHash: null, attempts: 0, nextAttemptAt: null, updatedAt: new Date(0) });
    expect(await ingest.process("src-x", "ws-1")).toEqual({ status: "error", code: "No text found", retryInSeconds: null });
    expect(db.sources[0]).toMatchObject({ status: "error", error: "No text found", attempts: 1, nextAttemptAt: null });
    expect(await ingest.sweep()).toEqual([]);
    expect(calls).toEqual([]);
    db.sources.push({ id: "src-url", workspaceId: "ws-1", kind: "url", status: "queued", title: "Site", config: {}, contentHash: null, attempts: 0, nextAttemptAt: null, updatedAt: new Date(0) });
    expect(await ingest.process("src-url", "ws-1")).toMatchObject({ status: "error", code: "url_invalid", retryInSeconds: null });
  });

  it("a flaky embeddings call backs off, retries through the sweep, and stops after the attempt limit", async () => {
    const { db, ingest, embedder, advance } = memory();
    const note = await ingest.createNote("ws-1", { title: "Fees", text: "DLD fee is 4%." });
    embedder.fail = new EmbeddingError("embedding_5xx", true);
    const first = await ingest.process(note.id, "ws-1");
    expect(first).toEqual({ status: "error", code: "embedding_5xx", retryInSeconds: retryDelaySeconds(1) });
    expect(await ingest.sweep()).toEqual([]);
    advance(retryDelaySeconds(1) * 1000);
    expect(await ingest.sweep()).toEqual([{ sourceId: note.id, workspaceId: "ws-1" }]);
    for (let attempt = 2; attempt <= MAX_INGEST_ATTEMPTS; attempt += 1) {
      const outcome = await ingest.process(note.id, "ws-1");
      expect(outcome).toMatchObject({ status: "error", retryInSeconds: attempt < MAX_INGEST_ATTEMPTS ? retryDelaySeconds(attempt) : null });
      advance(10 * 60_000);
    }
    expect(db.sources[0]).toMatchObject({ status: "error", attempts: MAX_INGEST_ATTEMPTS });
    expect(await ingest.sweep()).toEqual([]);
    embedder.fail = new EmbeddingError("embeddings_unavailable", false);
    await ingest.updateNote("ws-1", note.id, { title: "Fees", text: "DLD fee is 4%." });
    expect(await ingest.process(note.id, "ws-1")).toMatchObject({ status: "error", code: "embeddings_unavailable", retryInSeconds: null });
  });

  it("a fresh claim held by another worker is skipped, and a stale one is taken over", async () => {
    const { db, ingest, advance } = memory();
    const note = await ingest.createNote("ws-1", { title: "Fees", text: "DLD fee is 4%." });
    db.sources[0]!.status = "syncing";
    db.sources[0]!.updatedAt = new Date(Date.parse("2026-10-11T09:00:00Z"));
    expect(await ingest.process(note.id, "ws-1")).toEqual({ status: "skipped", reason: "busy" });
    advance(11 * 60_000);
    expect(await ingest.sweep()).toEqual([{ sourceId: note.id, workspaceId: "ws-1" }]);
    expect(await ingest.process(note.id, "ws-1")).toMatchObject({ status: "ready" });
    expect(await ingest.process("nope", "ws-1")).toEqual({ status: "missing" });
  });

  it("trial caps refuse a new source with 402 and stop an oversized index without deleting existing chunks", async () => {
    process.env.PRODUCT_MODE = "1";
    const { db, ingest } = memory();
    for (let index = 0; index < 10; index += 1) await ingest.createNote("ws-1", { title: `Note ${index}`, text: "Short." });
    const capped = await rejection(() => ingest.createNote("ws-1", { title: "Eleventh", text: "Short." }));
    expect(capped).toBeInstanceOf(HttpException);
    expect((capped as HttpException).getStatus()).toBe(402);
    expect((capped as HttpException).getResponse()).toMatchObject({ code: "plan_limit", field: "sources", limit: 10 });
    expect(await ingest.createNote("ws-2", { title: "Other workspace", text: "Short." })).toMatchObject({ status: "queued" });

    await ingest.process(String(db.sources[0]!.id), "ws-1");
    const before = db.chunks.length;
    const huge = Array.from({ length: 520 }, (_, index) => `# Section ${index}\n\nLine ${index}.`).join("\n\n");
    await ingest.updateNote("ws-1", String(db.sources[1]!.id), { title: "Huge", text: huge });
    expect(await ingest.process(String(db.sources[1]!.id), "ws-1")).toMatchObject({ status: "error", code: "plan_limit", retryInSeconds: null });
    expect(db.chunks).toHaveLength(before);

    db.workspaces.push({ id: "ws-paid", plan: "growth", billingStatus: "active", founding: false });
    for (let index = 0; index < 11; index += 1) {
      expect(await ingest.createNote("ws-paid", { title: `Paid ${index}`, text: "Short." })).toMatchObject({ status: "queued" });
    }
    db.workspaces.push({ id: "ws-founding", plan: "trial", billingStatus: "trialing", founding: true });
    for (let index = 0; index < 10; index += 1) await ingest.createNote("ws-founding", { title: `Founding ${index}`, text: "Short." });
    const founding = await rejection(() => ingest.createNote("ws-founding", { title: "Eleventh", text: "Short." }));
    expect((founding as HttpException).getResponse()).toMatchObject({ code: "plan_limit", field: "sources", limit: 10 });
  });

  it("validates note input and only touches the caller's own notes", async () => {
    const { ingest } = memory();
    expect((await rejection(() => ingest.createNote("ws-1", { title: "", text: "x" })) as BadRequestException).getResponse()).toMatchObject({ code: "invalid_title" });
    expect((await rejection(() => ingest.createNote("ws-1", { title: "T", text: " " })) as BadRequestException).getResponse()).toMatchObject({ code: "text_required" });
    expect((await rejection(() => ingest.createNote("ws-1", { title: "T", text: "x".repeat(50_001) })) as BadRequestException).getResponse()).toMatchObject({
      code: "text_too_long",
    });
    const note = await ingest.createNote("ws-1", { title: "T", text: "Body." });
    expect(await rejection(() => ingest.updateNote("ws-2", note.id, { title: "T", text: "Stolen." }))).toBeInstanceOf(NotFoundException);
    expect(await rejection(() => ingest.remove("ws-2", note.id))).toBeInstanceOf(NotFoundException);
    expect(await ingest.remove("ws-1", note.id)).toEqual({ ok: true });
  });

  it("a transaction that rolls back never calls the embeddings API", async () => {
    const { db, ingest, calls, control } = memory();
    const note = await ingest.createNote("ws-1", { title: "Fees", text: "DLD fee is 4%." });
    control.failTransaction = true;
    expect(await ingest.process(note.id, "ws-1")).toMatchObject({ status: "error", code: "ingest_failed" });
    expect(db.sources.find((row) => row.id === note.id)).toMatchObject({ status: "error", error: "ingest_failed" });
    expect(calls).toEqual([]);
    expect(db.chunks).toEqual([]);
    expect(db.costs).toEqual([]);
  });

  it("a failed vector write is reused from the workspace cache and is not shared with another workspace", async () => {
    const { db, ingest, calls, stored, control } = memory();
    const note = await ingest.createNote("ws-1", { title: "Fees", text: "DLD fee is 4%." });
    control.failVectorWrites = 1;
    expect(await ingest.process(note.id, "ws-1")).toMatchObject({ status: "error", code: "ingest_failed" });
    expect(calls).toHaveLength(1);
    expect(db.costs).toHaveLength(1);
    expect([...stored.keys()]).toEqual([]);

    expect(await ingest.process(note.id, "ws-1")).toMatchObject({ status: "ready", embedded: 0 });
    expect(calls).toHaveLength(1);
    expect(db.costs).toHaveLength(1);
    expect(db.chunks.every((chunk) => stored.has(String(chunk.id)))).toBe(true);

    const other = await ingest.createNote("ws-2", { title: "Fees", text: "DLD fee is 4%." });
    expect(await ingest.process(other.id, "ws-2")).toMatchObject({ status: "ready", embedded: 1 });
    expect(calls).toHaveLength(2);
  });

  it("retry requeues an exhausted source and the backoff exponent stays capped", async () => {
    const { db, ingest } = memory();
    const note = await ingest.createNote("ws-1", { title: "Fees", text: "DLD fee is 4%." });
    db.sources[0]!.status = "error";
    db.sources[0]!.attempts = MAX_INGEST_ATTEMPTS;
    db.sources[0]!.error = "ingest_failed";
    db.sources[0]!.nextAttemptAt = new Date("2026-10-11T12:00:00Z");
    const queued: string[] = [];
    ingest.attach(async (sourceId) => {
      queued.push(sourceId);
    });
    expect(await ingest.retry("ws-1", note.id)).toMatchObject({ id: note.id, status: "queued", error: null });
    expect(db.sources[0]).toMatchObject({ status: "queued", attempts: 0, error: null, nextAttemptAt: null });
    expect(queued).toEqual([note.id]);
    expect(await rejection(() => ingest.retry("ws-2", note.id))).toBeInstanceOf(NotFoundException);
    expect(retryDelaySeconds(1)).toBe(30);
    expect(retryDelaySeconds(4)).toBe(240);
    expect(retryDelaySeconds(100)).toBe(240);
  });
});

describe("vector helpers", () => {
  it("round-trip a 1024-dimension vector and refuse the wrong shape", () => {
    const vector = Array.from({ length: EMBEDDING_DIMS }, (_, index) => index / 1000);
    expect(parseVector(vectorLiteral(vector))).toEqual(vector);
    expect(() => vectorLiteral([1, 2, 3])).toThrow(EmbeddingError);
    expect(() => vectorLiteral(vector.map((value, index) => (index === 3 ? Number.NaN : value)))).toThrow(EmbeddingError);
    expect(parseVector("[1,2]")).toBeNull();
    expect(parseVector("not json")).toBeNull();
    expect(parseVector(null)).toBeNull();
    expect(sha256("a")).toHaveLength(64);
  });
});
