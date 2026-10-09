import { BadRequestException, HttpException, NotFoundException } from "@nestjs/common";
import { EMBEDDING_DIMS, MAX_INGEST_ATTEMPTS } from "@sabbaq/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  EmbeddingError,
  KnowledgeIngest,
  parseVector,
  retryDelaySeconds,
  sha256,
  vectorLiteral,
  type Embedder,
  type VectorStore,
} from "../src/knowledge-ingest";
import type { PrismaService } from "../src/prisma.service";

const previousMode = process.env.PRODUCT_MODE;

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

type Row = Record<string, unknown>;

function matches(row: Row, where: Row | undefined, db: { documents: Row[] }): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as Row[]).some((branch) => matches(row, branch, db));
    if (key === "document") {
      const doc = db.documents.find((item) => item.id === row.documentId);
      return Boolean(doc) && matches(doc!, value as Row, db);
    }
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const filter = value as { not?: unknown; in?: unknown[]; lt?: unknown; lte?: unknown };
      const actual = row[key];
      if ("not" in filter) return actual !== filter.not;
      if ("in" in filter) return (filter.in ?? []).includes(actual);
      if ("lt" in filter) return actual !== null && actual !== undefined && (actual as number) < (filter.lt as number);
      if ("lte" in filter) return actual !== null && actual !== undefined && (actual as number) <= (filter.lte as number);
    }
    return row[key] === value;
  });
}

function memory() {
  let seq = 0;
  const id = (prefix: string) => `${prefix}-${++seq}`;
  const db = {
    workspaces: [] as Row[],
    sources: [] as Row[],
    documents: [] as Row[],
    chunks: [] as Row[],
    costs: [] as Row[],
  };
  let clock = new Date("2026-10-11T09:00:00Z").getTime();
  const tick = () => new Date((clock += 1000));
  const prisma = {
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => db.workspaces.find((row) => row.id === where.id) ?? null,
      findMany: async () => db.workspaces.map((row) => ({ ...row })),
    },
    knowledgeSource: {
      findFirst: async ({ where }: { where: Row }) => db.sources.find((row) => matches(row, where, db)) ?? null,
      findMany: async ({ where, take }: { where?: Row; take?: number }) => db.sources.filter((row) => matches(row, where, db)).slice(0, take ?? 1000),
      count: async ({ where }: { where?: Row }) => db.sources.filter((row) => matches(row, where, db)).length,
      create: async ({ data }: { data: Row }) => {
        const row = { id: id("src"), status: "queued", config: {}, error: null, contentHash: null, syncedAt: null, attempts: 0, nextAttemptAt: null, createdAt: tick(), updatedAt: tick(), ...data };
        db.sources.push(row);
        return { ...row };
      },
      update: async ({ where, data }: { where: { id: string }; data: Row }) => {
        const row = db.sources.find((item) => item.id === where.id);
        if (!row) throw new Error("missing source");
        Object.assign(row, data, { updatedAt: tick() });
        return { ...row };
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const rows = db.sources.filter((row) => matches(row, where, db));
        for (const row of rows) Object.assign(row, data, { updatedAt: tick() });
        return { count: rows.length };
      },
      delete: async ({ where }: { where: { id: string } }) => {
        db.sources = db.sources.filter((row) => row.id !== where.id);
        const docs = db.documents.filter((row) => row.sourceId === where.id).map((row) => row.id);
        db.documents = db.documents.filter((row) => row.sourceId !== where.id);
        db.chunks = db.chunks.filter((row) => !docs.includes(row.documentId));
        return { id: where.id };
      },
    },
    knowledgeDocument: {
      findMany: async ({ where, select }: { where: Row; select?: Row }) =>
        db.documents
          .filter((row) => matches(row, where, db))
          .map((row) => (select && "_count" in select ? { ...row, _count: { chunks: db.chunks.filter((chunk) => chunk.documentId === row.id).length } } : { ...row })),
      create: async ({ data }: { data: Row }) => {
        const row = { id: id("doc"), createdAt: tick(), ...data };
        db.documents.push(row);
        return { ...row };
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const rows = db.documents.filter((row) => matches(row, where, db));
        for (const row of rows) Object.assign(row, data);
        return { count: rows.length };
      },
    },
    knowledgeChunk: {
      count: async ({ where }: { where: Row }) => db.chunks.filter((row) => matches(row, where, db)).length,
      deleteMany: async ({ where }: { where: Row }) => {
        const before = db.chunks.length;
        db.chunks = db.chunks.filter((row) => !matches(row, where, db));
        return { count: before - db.chunks.length };
      },
      createMany: async ({ data }: { data: Row[] }) => {
        db.chunks.push(...data.map((row) => ({ ...row })));
        return { count: data.length };
      },
    },
    costEvent: {
      create: async ({ data }: { data: Row }) => {
        db.costs.push(data);
        return data;
      },
    },
  };
  const stored = new Map<string, number[]>();
  const vectors: VectorStore = {
    existing: async (workspaceId, hashes) => {
      const found = new Map<string, number[]>();
      for (const chunk of db.chunks) {
        const vector = stored.get(String(chunk.id));
        if (chunk.workspaceId === workspaceId && vector && hashes.includes(String(chunk.contentHash))) found.set(String(chunk.contentHash), vector);
      }
      return found;
    },
    write: async (_tx, workspaceId, rows) => {
      for (const row of rows) {
        const chunk = db.chunks.find((item) => item.id === row.id && item.workspaceId === workspaceId);
        if (chunk) stored.set(row.id, row.vector);
      }
    },
  };
  const calls: string[][] = [];
  const embedder: Embedder & { fail: EmbeddingError | null } = {
    fail: null,
    embed: async (texts) => {
      if (embedder.fail) throw embedder.fail;
      calls.push(texts);
      return { vectors: texts.map((_, index) => Array.from({ length: EMBEDDING_DIMS }, () => index / 10)), inputTokens: texts.length * 10 };
    },
  };
  const ingest = new KnowledgeIngest(prisma as unknown as PrismaService, embedder, vectors, () => new Date(clock));
  return { db, ingest, calls, embedder, stored, advance: (ms: number) => (clock += ms) };
}

async function rejection(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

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
    expect(await ingest.process("src-url", "ws-1")).toMatchObject({ status: "error", code: "unsupported_kind", retryInSeconds: null });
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
