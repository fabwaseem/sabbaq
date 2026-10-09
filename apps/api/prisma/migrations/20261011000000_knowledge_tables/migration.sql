-- pgvector must be installed on the server (image pgvector/pgvector:pg18). Take a backup before the first run on production.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
    RAISE EXCEPTION 'pgvector is not installed on this Postgres server. Switch to the pgvector/pgvector:pg18 image (docs/self-serve/06-ai-knowledge-base-rag.md), then rerun migrations.';
  END IF;
END
$$;

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE "KnowledgeSource" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "title" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "error" TEXT,
    "contentHash" TEXT,
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "KnowledgeDocument" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "embeddingModel" TEXT NOT NULL,
    "embeddingDims" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KnowledgeDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "KnowledgeChunk" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "textNorm" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "embedding" vector(1024),
    "searchEn" tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, "textNorm")) STORED,
    "searchAr" tsvector GENERATED ALWAYS AS (to_tsvector('arabic'::regconfig, "textNorm")) STORED,
    "tokenCount" INTEGER NOT NULL,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KnowledgeChunk_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "KnowledgeSource_workspaceId_status_idx" ON "KnowledgeSource"("workspaceId", "status");

CREATE UNIQUE INDEX "KnowledgeDocument_sourceId_version_key" ON "KnowledgeDocument"("sourceId", "version");

CREATE INDEX "KnowledgeDocument_workspaceId_active_idx" ON "KnowledgeDocument"("workspaceId", "active");

CREATE INDEX "KnowledgeChunk_workspaceId_documentId_idx" ON "KnowledgeChunk"("workspaceId", "documentId");

CREATE INDEX "KnowledgeChunk_workspaceId_contentHash_idx" ON "KnowledgeChunk"("workspaceId", "contentHash");

CREATE INDEX "KnowledgeChunk_embedding_hnsw_idx" ON "KnowledgeChunk" USING hnsw ("embedding" vector_cosine_ops);

CREATE INDEX "KnowledgeChunk_searchEn_idx" ON "KnowledgeChunk" USING gin ("searchEn");

CREATE INDEX "KnowledgeChunk_searchAr_idx" ON "KnowledgeChunk" USING gin ("searchAr");

ALTER TABLE "KnowledgeSource" ADD CONSTRAINT "KnowledgeSource_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "KnowledgeDocument" ADD CONSTRAINT "KnowledgeDocument_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "KnowledgeSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "KnowledgeDocument" ADD CONSTRAINT "KnowledgeDocument_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "KnowledgeChunk" ADD CONSTRAINT "KnowledgeChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "KnowledgeDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "KnowledgeChunk" ADD CONSTRAINT "KnowledgeChunk_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
