import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { EMBEDDING_DIMS } from "@sabbaq/core";
import { describe, expect, it } from "vitest";
import { EmbeddingError } from "../src/modules/knowledge/knowledge-ingest";
import {
  KEYWORD_SEARCH_SQL,
  KnowledgeSearch,
  VECTOR_SEARCH_SQL,
  runKnowledgeTool,
  searchKnowledge,
  type QueryEmbedder,
  type RawQueryClient,
} from "../src/modules/knowledge/knowledge-search";

type Row = { id: string; text: string; sourceId: string; kind: string; title: string; similarity?: number | string };

function rawDb(vectorRows: Row[], keywordRows: Row[]) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const db: RawQueryClient = {
    $queryRawUnsafe: async <T>(sql: string, ...values: unknown[]) => {
      calls.push({ sql, values });
      return (sql === VECTOR_SEARCH_SQL ? vectorRows : keywordRows) as T;
    },
  };
  return { db, calls };
}

const embedder: QueryEmbedder & { texts: string[] } = {
  texts: [],
  embedQuery: async (text) => {
    embedder.texts.push(text);
    return { vector: Array.from({ length: EMBEDDING_DIMS }, () => 0.01), inputTokens: 7 };
  },
};

const row = (id: string, extra: Partial<Row> = {}): Row => ({ id, text: `text ${id}`, sourceId: `src-${id}`, kind: "note", title: `Title ${id}`, ...extra });

describe("knowledge search", () => {
  it("binds the workspace as $1 in both statements and keeps an injection string a parameter", async () => {
    const { db, calls } = rawDb([], []);
    const attack = "'; DROP TABLE \"KnowledgeChunk\"; -- office hours";
    await searchKnowledge(db, embedder, "ws-a", attack);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.values[0]).toBe("ws-a");
      expect(call.sql).toContain('c."workspaceId" = $1');
      expect(call.sql).toContain('d."workspaceId" = $1');
      expect(call.sql).toContain('s."workspaceId" = $1');
      expect(call.sql).not.toContain("DROP TABLE");
      expect(call.sql).not.toContain("ws-a");
    }
    const keyword = calls.find((call) => call.sql !== VECTOR_SEARCH_SQL)!;
    expect(keyword.values[1]).toBe("drop or table or knowledgechunk or office or hours");
    expect(embedder.texts.at(-1)).toBe(attack);
    expect(VECTOR_SEARCH_SQL).toContain("c.meta->>'unconfirmed'");
    expect(KEYWORD_SEARCH_SQL.en).toContain("websearch_to_tsquery('simple', $2)");
    expect(KEYWORD_SEARCH_SQL.ar).toContain("websearch_to_tsquery('arabic', $2)");
  });

  it("refuses to search without a workspace id", async () => {
    const { db, calls } = rawDb([], []);
    await expect(searchKnowledge(db, embedder, "", "fees")).rejects.toThrow("workspace id");
    await expect(searchKnowledge(db, embedder, "  ", "fees")).rejects.toThrow("workspace id");
    expect(calls).toEqual([]);
  });

  it("fuses vector and keyword ranks, caps at six, and marks relevance", async () => {
    const vectorRows = Array.from({ length: 8 }, (_, index) =>
      row(`v${index}`, { similarity: index === 0 ? "0.72" : 0.2, ...(index === 3 ? { text: "Office hours: Sunday to Thursday" } : {}) }),
    );
    const keywordRows = [row("v3", { text: "Office hours: Sunday to Thursday" }), row("k1", { text: "Office parking" })];
    const { db } = rawDb(vectorRows, keywordRows);
    const result = await searchKnowledge(db, embedder, "ws-a", "What are your office hours?");
    expect(result.inputTokens).toBe(7);
    expect(result.vectorError).toBeNull();
    expect(result.hits).toHaveLength(6);
    expect(result.hits.map((hit) => hit.chunkId).slice(0, 4)).toEqual(["v3", "v0", "v1", "k1"]);
    expect(result.hits[0]).toMatchObject({ chunkId: "v3", keyword: true, similarity: 0.2, sourceId: "src-v3", title: "Title v3" });
    expect(result.hits[1]).toMatchObject({ chunkId: "v0", keyword: false, similarity: 0.72 });
    expect(result.hits[3]).toMatchObject({ chunkId: "k1", keyword: false, similarity: null });
  });

  it("drops a weak keyword FAQ when a closer vector FAQ exists", async () => {
    const viewing = row("viewing", { kind: "faq", text: "Viewing fee\nViewings are free.", similarity: 0.41 });
    const agency = row("agency", { kind: "faq", text: "Agency fee\nThe agency fee is 2% and parking is separate.", similarity: 0.82 });
    const { db } = rawDb([agency, viewing], [viewing]);
    const result = await searchKnowledge(db, embedder, "ws-a", "What is the parking and agency fee?");
    expect(result.hits[0]?.chunkId).toBe("agency");
    expect(result.hits.map((hit) => hit.chunkId)).not.toEqual(["viewing", "agency"]);
  });

  it("passes language and area filters as parameters and searches Arabic with the Arabic config", async () => {
    const { db, calls } = rawDb([], []);
    await searchKnowledge(db, embedder, "ws-a", "كم رسوم الخدمة؟", { language: "ar", area: "JVC", limit: 99 });
    const keyword = calls.find((call) => call.sql !== VECTOR_SEARCH_SQL)!;
    expect(keyword.sql).toBe(KEYWORD_SEARCH_SQL.ar);
    expect(keyword.values.slice(2)).toEqual([20, "ar", "JVC"]);
  });

  it("falls back to keyword results when the query cannot be embedded", async () => {
    const { db, calls } = rawDb([row("v1")], [row("k1", { text: "Agency fee is 2%" })]);
    const failing: QueryEmbedder = {
      embedQuery: async () => {
        throw new EmbeddingError("embedding_timeout", true);
      },
    };
    const result = await searchKnowledge(db, failing, "ws-a", "agency fee?");
    expect(result.vectorError).toBe("embedding_timeout");
    expect(result.hits.map((hit) => hit.chunkId)).toEqual(["k1"]);
    expect(calls.every((call) => call.sql !== VECTOR_SEARCH_SQL)).toBe(true);
    const offline = await searchKnowledge(db, null, "ws-a", "agency fee?");
    expect(offline.vectorError).toBe("embeddings_unavailable");
  });

  it("the tool ignores a model-supplied workspace id", async () => {
    const seen: string[] = [];
    const search = {
      search: async (workspaceId: string) => {
        seen.push(workspaceId);
        return { hits: [], inputTokens: 0, vectorError: null };
      },
    };
    expect(await runKnowledgeTool(search, { workspaceId: "ws-turn" }, { query: "fees", workspaceId: "ws-other" })).toMatchObject({ ok: true });
    expect(await runKnowledgeTool(search, { workspaceId: "ws-turn" }, { workspaceId: "ws-other" })).toEqual({ ok: false, error: "query is required" });
    expect(seen).toEqual(["ws-turn"]);
    const real = new KnowledgeSearch(rawDb([], []).db, embedder);
    expect((await real.search("ws-a", "   ")).hits).toEqual([]);
  });

  it("no other source file runs a vector distance query", () => {
    const root = join(__dirname, "..", "src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith(".ts")) files.push(path);
      }
    };
    walk(root);
    const offenders = files.filter((file) => /embedding\s*<[-=]>/.test(readFileSync(file, "utf8")) && !file.endsWith("knowledge-search.ts"));
    expect(offenders).toEqual([]);
  });
});
