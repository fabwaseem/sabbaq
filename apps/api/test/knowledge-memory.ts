import { EMBEDDING_DIMS } from "@sabbaq/core";
import { EmbeddingError, KnowledgeIngest, clearEmbeddingCache, type Embedder, type IngestOptions, type VectorStore } from "../src/modules/knowledge/knowledge-ingest";
import type { PrismaService } from "../src/modules/common/prisma.service";

export type Row = Record<string, unknown>;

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

export function memory(options: IngestOptions = {}) {
  clearEmbeddingCache();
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
  const control = { failTransaction: false, failVectorWrites: 0 };
  const prisma = {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      if (control.failTransaction) throw new Error("transaction rolled back");
      return fn(prisma);
    },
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
      findMany: async ({ where, orderBy, take }: { where?: Row; orderBy?: { ordinal?: "asc" | "desc" }; take?: number }) => {
        let rows = db.chunks.filter((row) => matches(row, where, db));
        if (orderBy?.ordinal) {
          const dir = orderBy.ordinal === "desc" ? -1 : 1;
          rows = [...rows].sort((a, b) => ((Number(a.ordinal) || 0) - (Number(b.ordinal) || 0)) * dir || String(a.id).localeCompare(String(b.id)) * dir);
        }
        if (take !== undefined) rows = rows.slice(0, take);
        return rows.map((row) => ({ ...row }));
      },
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
      if (control.failVectorWrites > 0) {
        control.failVectorWrites -= 1;
        throw new Error("vector write failed");
      }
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
  const ingest = new KnowledgeIngest(prisma as unknown as PrismaService, embedder, vectors, () => new Date(clock), options);
  return { db, ingest, calls, embedder, stored, control, advance: (ms: number) => (clock += ms) };
}

export async function rejection(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}
