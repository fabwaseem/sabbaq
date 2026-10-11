import {
  KNOWLEDGE_CANDIDATES,
  KNOWLEDGE_RESULT_LIMIT,
  MAX_KNOWLEDGE_QUERY,
  detectLanguage,
  fuseRanks,
  keywordRelevant,
  queryTerms,
  type KnowledgeHit,
} from "@sabbaq/core";
import { vectorLiteral } from "./knowledge-ingest";
import { assertTenantRawWorkspace } from "../workspace/raw-sql-scope";

export interface RawQueryClient {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
}

export interface QueryEmbedder {
  embedQuery(text: string, timeoutMs?: number): Promise<{ vector: number[]; inputTokens: number }>;
}

export interface KnowledgeFilters {
  /** Chunks in this language or `mixed`. */
  language?: "en" | "ar" | null;
  area?: string | null;
  limit?: number;
}

export interface KnowledgeSearchResult {
  hits: KnowledgeHit[];
  /** Tokens of the query embedding, for the cost ledger. */
  inputTokens: number;
  /** Set when the vector half was skipped. The keyword half still ran. */
  vectorError: string | null;
}

interface ChunkRow {
  id: string;
  text: string;
  sourceId: string;
  kind: string;
  title: string;
  similarity?: number | string | null;
}

/*
 * Prisma adds no workspace filter to raw SQL. Every statement below binds the workspace as $1
 * and repeats it on the chunk, the document, and the source. Nothing from the caller is
 * concatenated into the SQL text; the query, vector, limit, and filters are bound parameters.
 */
const CHUNK_FROM = `FROM "KnowledgeChunk" c
  JOIN "KnowledgeDocument" d ON d.id = c."documentId" AND d."workspaceId" = $1 AND d.active = true
  JOIN "KnowledgeSource" s ON s.id = d."sourceId" AND s."workspaceId" = $1`;
const CHUNK_FILTERS = `c."workspaceId" = $1
  AND COALESCE(c.meta->>'unconfirmed', 'false') <> 'true'
  AND ($4::text IS NULL OR c.meta->>'language' IN ($4::text, 'mixed'))
  AND ($5::text IS NULL OR c.meta->>'area' = $5::text)`;

export const VECTOR_SEARCH_SQL = `SELECT c.id, c.text, s.id AS "sourceId", s.kind, s.title, 1 - (c.embedding <=> $2::vector) AS similarity
${CHUNK_FROM}
WHERE ${CHUNK_FILTERS} AND c.embedding IS NOT NULL
ORDER BY c.embedding <=> $2::vector, c.id
LIMIT $3`;

export const KEYWORD_SEARCH_SQL = {
  en: `SELECT c.id, c.text, s.id AS "sourceId", s.kind, s.title
${CHUNK_FROM}
WHERE ${CHUNK_FILTERS} AND c."searchEn" @@ websearch_to_tsquery('simple', $2)
ORDER BY ts_rank_cd(c."searchEn", websearch_to_tsquery('simple', $2)) DESC, c.id
LIMIT $3`,
  ar: `SELECT c.id, c.text, s.id AS "sourceId", s.kind, s.title
${CHUNK_FROM}
WHERE ${CHUNK_FILTERS} AND c."searchAr" @@ websearch_to_tsquery('arabic', $2)
ORDER BY ts_rank_cd(c."searchAr", websearch_to_tsquery('arabic', $2)) DESC, c.id
LIMIT $3`,
} as const;

/**
 * The only knowledge search. Vector top 20 and keyword top 20 inside one workspace,
 * fused with reciprocal rank fusion. Unconfirmed chunks never come back.
 */
export async function searchKnowledge(
  db: RawQueryClient,
  embedder: QueryEmbedder | null,
  workspaceId: string,
  query: string,
  filters: KnowledgeFilters = {},
  timeoutMs?: number,
): Promise<KnowledgeSearchResult> {
  if (typeof workspaceId !== "string" || !workspaceId.trim()) throw new Error("searchKnowledge needs a workspace id");
  assertTenantRawWorkspace(workspaceId);
  const text = query.trim().slice(0, MAX_KNOWLEDGE_QUERY);
  const limit = Math.min(Math.max(1, Math.floor(filters.limit ?? KNOWLEDGE_RESULT_LIMIT)), KNOWLEDGE_CANDIDATES);
  if (!text) return { hits: [], inputTokens: 0, vectorError: null };
  const language = filters.language === "en" || filters.language === "ar" ? filters.language : null;
  const area = typeof filters.area === "string" && filters.area.trim() ? filters.area.trim() : null;
  const terms = queryTerms(text);

  let inputTokens = 0;
  let vectorError: string | null = null;
  const vectorPromise = (async (): Promise<ChunkRow[]> => {
    if (!embedder) {
      vectorError = "embeddings_unavailable";
      return [];
    }
    try {
      const embedded = await embedder.embedQuery(text, timeoutMs);
      inputTokens = embedded.inputTokens;
      return await db.$queryRawUnsafe<ChunkRow[]>(VECTOR_SEARCH_SQL, workspaceId, vectorLiteral(embedded.vector), KNOWLEDGE_CANDIDATES, language, area);
    } catch (error) {
      vectorError = error instanceof Error && "code" in error ? String((error as { code: unknown }).code) : "vector_search_failed";
      return [];
    }
  })();
  const keywordPromise =
    terms.length === 0
      ? Promise.resolve([] as ChunkRow[])
      : db.$queryRawUnsafe<ChunkRow[]>(
          KEYWORD_SEARCH_SQL[detectLanguage(text) === "ar" ? "ar" : "en"],
          workspaceId,
          terms.join(" or "),
          KNOWLEDGE_CANDIDATES,
          language,
          area,
        );
  const [vectorRows, keywordRows] = await Promise.all([vectorPromise, keywordPromise]);
  // A weak keyword FAQ ("fee") must not outrank a closer vector hit when embeddings exist.
  const keywordRanked =
    vectorRows.length > 0 ? keywordRows.filter((row) => row.kind !== "faq" || keywordRelevant(terms, row.text)) : keywordRows;

  const rows = new Map<string, ChunkRow>();
  for (const row of [...vectorRows, ...keywordRanked]) if (!rows.has(row.id)) rows.set(row.id, row);
  const similarity = new Map(vectorRows.map((row) => [row.id, toNumber(row.similarity)]));
  const keywordIds = new Set(keywordRanked.map((row) => row.id));
  const hits = fuseRanks([vectorRows.map((row) => row.id), keywordRanked.map((row) => row.id)])
    .slice(0, limit)
    .flatMap(({ id, score }): KnowledgeHit[] => {
      const row = rows.get(id);
      if (!row) return [];
      return [
        {
          chunkId: row.id,
          sourceId: row.sourceId,
          title: row.title,
          text: row.text,
          kind: row.kind,
          similarity: similarity.get(id) ?? null,
          keyword: keywordIds.has(id) && keywordRelevant(terms, row.text),
          score,
        },
      ];
    });
  return { hits, inputTokens, vectorError };
}

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export class KnowledgeSearch {
  constructor(
    private readonly db: RawQueryClient,
    private readonly embedder: QueryEmbedder | null,
  ) {}

  search(workspaceId: string, query: string, filters?: KnowledgeFilters, timeoutMs?: number): Promise<KnowledgeSearchResult> {
    return searchKnowledge(this.db, this.embedder, workspaceId, query, filters, timeoutMs);
  }
}

/**
 * The `search_knowledge` tool. The workspace comes from the turn context; a `workspaceId`
 * in the model's arguments is ignored.
 */
export async function runKnowledgeTool(
  search: Pick<KnowledgeSearch, "search">,
  ctx: { workspaceId: string; timeoutMs?: number },
  args: Record<string, unknown>,
): Promise<{ ok: true; result: KnowledgeSearchResult } | { ok: false; error: string }> {
  const query = typeof args.query === "string" ? args.query : "";
  if (!query.trim()) return { ok: false, error: "query is required" };
  const filters: KnowledgeFilters = {
    language: args.language === "en" || args.language === "ar" ? args.language : null,
    area: typeof args.area === "string" ? args.area : null,
  };
  return { ok: true, result: await search.search(ctx.workspaceId, query, filters, ctx.timeoutMs) };
}
