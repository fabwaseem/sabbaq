import { createHash, randomUUID } from "crypto";
import { BadRequestException, ConflictException, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { Prisma } from "../../generated/prisma/client";
import {
  EMBEDDING_DIMS,
  EMBEDDING_MODEL,
  MAX_INGEST_ATTEMPTS,
  MAX_NOTE_CHARS,
  MAX_SOURCE_TITLE,
  chunkKnowledge,
  documentLanguage,
  embeddingCostUsd,
  faqKnowledgeText,
  productMode,
  searchText,
  type FaqEntry,
  type KnowledgeKind,
  type KnowledgeStatus,
} from "@sabbaq/core";
import {
  FILE_MIME,
  FileReadError,
  MAX_FILE_PAGES,
  SCANNED_PAGE_CAP,
  assertUpload,
  detectFileType,
  extractFile,
  fileTitle,
  paymentPlanLines,
  tooManyPages,
} from "./knowledge-files";
import { CrawlError, DEFAULT_CRAWL_PAGES, HttpSiteCrawler, crawlText, seedUrl, type CrawlResult, type SiteCrawler } from "./knowledge-crawl";
import { ObjectStoreError, knowledgeObjectKey, type ObjectStore } from "../common/object-store";
import { knowledgeCaps, knowledgeLimit } from "../billing/plan-limits";
import type { PrismaService } from "../common/prisma.service";
import { assertTenantRawWorkspace } from "../workspace/raw-sql-scope";
import { checkedAddress, defaultLookup, SafeUrlError, type HostLookup } from "../common/safe-url";
import { withSystemScope, withWorkspace } from "../workspace/workspace-scope";

export class EmbeddingError extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(code);
    this.name = "EmbeddingError";
  }
}

export interface Embedder {
  embed(texts: string[]): Promise<{ vectors: number[][]; inputTokens: number }>;
}

/** Reads a scanned PDF. Absent when no vision-capable key is configured. */
export interface ScannedReader {
  readScannedPdf(buffer: Buffer, filename: string): Promise<{ text: string; inputTokens: number; outputTokens: number; usd: number; model: string }>;
}

export interface IngestOptions {
  store?: ObjectStore | null;
  scanned?: ScannedReader | null;
  crawler?: SiteCrawler;
  /** Seed checks at save time. Tests pass a resolver so no live DNS is needed. */
  lookup?: HostLookup;
}

interface SiteConfig {
  url: string;
  pages?: number;
  warning?: CrawlResult["warning"];
}

/** A crawled site is due again after this long. */
export const RECRAWL_AFTER_MS = 7 * 24 * 60 * 60_000;

interface FileConfig {
  key: string;
  fileName: string;
  mimeType: string;
  bytes: number;
  pages: number;
  sha256: string;
  scanned: boolean;
  paymentPlanDraft?: { lines: string[] } | null;
  paymentPlanConfirmed?: boolean;
}

interface IngestInput {
  title: string;
  /** What the content hash covers. Text for notes and FAQs, the file hash for uploads. */
  basis: string;
  load: () => Promise<{ text: string; unconfirmed: string[] }>;
}

/** Raw SQL for the vector column, which Prisma cannot read or write. Every statement binds the workspace. */
export interface VectorStore {
  /** Vectors already stored for these chunk hashes in this workspace. */
  existing(workspaceId: string, hashes: string[]): Promise<Map<string, number[]>>;
  write(tx: PrismaService, workspaceId: string, rows: Array<{ id: string; vector: number[] }>): Promise<void>;
}

export type IngestOutcome =
  | { status: "ready"; chunks: number; embedded: number }
  | { status: "partial"; chunks: number; embedded: number; message: string }
  | { status: "skipped"; reason: "unchanged" | "busy" }
  | { status: "error"; code: string; retryInSeconds: number | null }
  | { status: "missing" };

/** A crawl that passed the passage cap kept the first passages instead of failing the source. */
export function passageCapMessage(kept: number, total: number, cap: number): string {
  return `Kept ${kept} of ${total} passages (plan cap ${cap}).`;
}

/**
 * Share of the plan passage cap one website crawl may keep.
 * The rest stays free for files, notes, and FAQs.
 */
export const WEBSITE_PASSAGE_SHARE = 0.6;

/** Passages a single website crawl may store. Trial (500) keeps 300. */
export function websitePassageCap(planChunks: number): number {
  if (!Number.isFinite(planChunks) || planChunks <= 0) return 0;
  return Math.floor(planChunks * WEBSITE_PASSAGE_SHARE);
}

export type IngestSender = (sourceId: string, workspaceId: string, delaySeconds?: number) => Promise<void>;

const EMBED_BATCH = 64;
const STALE_CLAIM_MS = 10 * 60_000;
const RETRY_BASE_SECONDS = 30;
const ERROR_MAX = 200;
const EMBEDDING_CACHE_LIMIT = 4096;

/** Process-local vectors keyed by workspace and chunk hash. A failed write must not embed the same text again, and one workspace must not reuse another's vectors. */
const embeddingCache = new Map<string, number[]>();

function embeddingCacheKey(workspaceId: string, hash: string): string {
  return `${workspaceId}\0${hash}`;
}

export function clearEmbeddingCache(): void {
  embeddingCache.clear();
}

function rememberedEmbedding(workspaceId: string, hash: string): number[] | undefined {
  const key = embeddingCacheKey(workspaceId, hash);
  const hit = embeddingCache.get(key);
  if (!hit) return undefined;
  embeddingCache.delete(key);
  embeddingCache.set(key, hit);
  return hit;
}

function rememberEmbedding(workspaceId: string, hash: string, vector: number[]): void {
  const key = embeddingCacheKey(workspaceId, hash);
  if (embeddingCache.has(key)) embeddingCache.delete(key);
  embeddingCache.set(key, vector);
  while (embeddingCache.size > EMBEDDING_CACHE_LIMIT) {
    const oldest = embeddingCache.keys().next().value;
    if (oldest === undefined) break;
    embeddingCache.delete(oldest);
  }
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function retryDelaySeconds(attempt: number): number {
  const exponent = Math.min(Math.max(0, attempt - 1), MAX_INGEST_ATTEMPTS - 2);
  return RETRY_BASE_SECONDS * 2 ** exponent;
}

export class PgVectorStore implements VectorStore {
  constructor(private readonly prisma: PrismaService) {}

  async existing(workspaceId: string, hashes: string[]): Promise<Map<string, number[]>> {
    const found = new Map<string, number[]>();
    assertTenantRawWorkspace(workspaceId);
    if (hashes.length === 0) return found;
    const rows = await this.prisma.$queryRaw<Array<{ contentHash: string; embedding: string }>>`
      SELECT DISTINCT ON ("contentHash") "contentHash", embedding::text AS embedding
      FROM "KnowledgeChunk"
      WHERE "workspaceId" = ${workspaceId} AND "contentHash" = ANY(${hashes}::text[]) AND embedding IS NOT NULL`;
    for (const row of rows) {
      const vector = parseVector(row.embedding);
      if (vector) found.set(row.contentHash, vector);
    }
    return found;
  }

  async write(tx: PrismaService, workspaceId: string, rows: Array<{ id: string; vector: number[] }>): Promise<void> {
    assertTenantRawWorkspace(workspaceId);
    for (const row of rows) {
      await tx.$executeRaw`UPDATE "KnowledgeChunk" SET embedding = ${vectorLiteral(row.vector)}::vector WHERE id = ${row.id} AND "workspaceId" = ${workspaceId}`;
    }
  }
}

export function vectorLiteral(vector: number[]): string {
  if (vector.length !== EMBEDDING_DIMS || vector.some((value) => !Number.isFinite(value))) throw new EmbeddingError("embedding_shape", true);
  return `[${vector.join(",")}]`;
}

export function parseVector(text: string | null | undefined): number[] | null {
  if (typeof text !== "string") return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== EMBEDDING_DIMS || parsed.some((value) => typeof value !== "number")) return null;
    return parsed as number[];
  } catch {
    return null;
  }
}

class IngestError extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(code);
  }
}

interface SourceRow {
  id: string;
  workspaceId: string;
  kind: string;
  status: string;
  title: string;
  config: unknown;
  contentHash: string | null;
  attempts: number;
}

export interface KnowledgeSourceView {
  id: string;
  kind: KnowledgeKind;
  status: KnowledgeStatus;
  title: string;
  error: string | null;
  syncedAt: string | null;
  updatedAt: string;
  chunks: number;
  text?: string;
  file?: { name: string; pages: number; bytes: number; scanned: boolean };
  /** Figures the owner must confirm before retrieval may use them. */
  paymentPlan?: { lines: string[]; confirmed: boolean } | null;
  site?: { url: string; pages: number | null; warning: "page_cap" | "time_cap" | null };
}

/**
 * Turns knowledge sources into searchable chunks. `process` never throws: a bad source ends in
 * `error` with a short code and the job completes, so one file cannot poison the queue.
 */
export class KnowledgeIngest {
  private readonly log = new Logger(KnowledgeIngest.name);
  private sender: IngestSender | null = null;

  private readonly store: ObjectStore | null;
  private readonly scanned: ScannedReader | null;
  private readonly crawler: SiteCrawler;
  private readonly lookup: HostLookup;

  constructor(
    private readonly prisma: PrismaService,
    private readonly embedder: Embedder,
    private readonly vectors: VectorStore = new PgVectorStore(prisma),
    private readonly now: () => Date = () => new Date(),
    options: IngestOptions = {},
  ) {
    this.store = options.store ?? null;
    this.scanned = options.scanned ?? null;
    this.lookup = options.lookup ?? defaultLookup;
    this.crawler = options.crawler ?? new HttpSiteCrawler({ lookup: this.lookup });
  }

  /**
   * One website per workspace. Saving a new address replaces the old one; saving the same
   * address queues a re-crawl, which is a hash hit when nothing on the site changed.
   */
  async saveWebsite(workspaceId: string, input: { url?: unknown }): Promise<KnowledgeSourceView> {
    const url = seedUrl(input.url);
    try {
      await checkedAddress(url.href, this.lookup);
    } catch (error) {
      if (error instanceof SafeUrlError && error.code === "network") {
        throw new BadRequestException({ code: "url_fetch_failed", field: "url", message: "That website could not be reached" });
      }
      throw new BadRequestException({ code: "url_blocked", field: "url", message: "This address can't be used" });
    }
    const title = url.hostname.replace(/^www\./, "").slice(0, MAX_SOURCE_TITLE);
    const source = await withWorkspace(workspaceId, async () => {
      const current = await this.prisma.knowledgeSource.findFirst({ where: { workspaceId, kind: "url" } });
      if (current) {
        const same = siteConfig(current.config)?.url === url.href;
        if (same && (current.status === "queued" || current.status === "syncing")) return current;
        return await this.prisma.knowledgeSource.update({
          where: { id: current.id },
          data: {
            title,
            config: (same ? current.config : { url: url.href }) as Prisma.InputJsonObject,
            status: "queued",
            attempts: 0,
            nextAttemptAt: null,
            error: null,
            ...(same ? {} : { contentHash: null }),
          },
        });
      }
      const caps = await this.capsFor(workspaceId);
      if (caps) {
        const count = await this.prisma.knowledgeSource.count({ where: { workspaceId } });
        if (count >= caps.sources) throw knowledgeLimit("sources", caps.sources);
      }
      return await this.prisma.knowledgeSource.create({
        data: { workspaceId, kind: "url", title, status: "queued", config: { url: url.href } },
      });
    });
    await this.request(source.id, workspaceId);
    return view(source, 0);
  }

  get uploadsEnabled(): boolean {
    return this.store !== null;
  }

  /**
   * PDF or DOCX, checked by its bytes. The page count, the plan's page cap, and a duplicate check
   * run before anything is stored. A scanned PDF without a vision key fails here with "No text found".
   */
  async createFile(workspaceId: string, input: { buffer: unknown; name?: unknown }): Promise<KnowledgeSourceView> {
    const store = this.store;
    if (!store) throw new ServiceUnavailableException({ code: "uploads_unavailable", field: null, message: "File uploads are not configured" });
    const { buffer, type } = assertUpload(input.buffer);
    let extracted;
    try {
      extracted = await extractFile(buffer, type);
    } catch (error) {
      const code = error instanceof FileReadError ? error.code : "unreadable_file";
      throw new BadRequestException({
        code,
        field: "file",
        message: code === "encrypted_file" ? "Remove the password from the PDF and upload it again" : "The file could not be read",
      });
    }
    if (extracted.pages > MAX_FILE_PAGES) throw tooManyPages(extracted.pages);
    if (extracted.scanned) {
      if (!this.scanned) throw new BadRequestException({ code: "no_text_found", field: "file", message: "No text found" });
      if (extracted.pages > SCANNED_PAGE_CAP) {
        throw new BadRequestException({ code: "too_many_scanned_pages", field: "file", limit: SCANNED_PAGE_CAP, message: `Scanned files are limited to ${SCANNED_PAGE_CAP} pages` });
      }
    }
    const digest = createHash("sha256").update(buffer).digest("hex");
    const title = fileTitle(input.name);
    const source = await withWorkspace(workspaceId, async () => {
      const files = await this.prisma.knowledgeSource.findMany({ where: { workspaceId, kind: "file" }, select: { id: true, config: true } });
      if (files.some((row) => fileConfig(row.config)?.sha256 === digest)) {
        throw new ConflictException({ code: "duplicate_file", field: "file", message: "This file is already uploaded" });
      }
      const caps = await this.capsFor(workspaceId);
      if (caps) {
        const count = await this.prisma.knowledgeSource.count({ where: { workspaceId } });
        if (count >= caps.sources) throw knowledgeLimit("sources", caps.sources);
        const used = files.reduce((sum, row) => sum + (fileConfig(row.config)?.pages ?? 0), 0);
        if (used + extracted.pages > caps.filePages) throw knowledgeLimit("filePages", caps.filePages);
      }
      const id = randomUUID();
      const config: FileConfig = {
        key: knowledgeObjectKey(workspaceId, id),
        fileName: (typeof input.name === "string" ? input.name : title).slice(0, 200),
        mimeType: FILE_MIME[type],
        bytes: buffer.length,
        pages: extracted.pages,
        sha256: digest,
        scanned: extracted.scanned,
      };
      return await this.prisma.knowledgeSource.create({
        data: { id, workspaceId, kind: "file", title, status: "queued", config: config as unknown as Prisma.InputJsonObject },
      });
    });
    const key = (source.config as unknown as FileConfig).key;
    try {
      await store.put(key, buffer, FILE_MIME[type]);
    } catch (error) {
      this.log.warn(`Upload for source ${source.id} was not stored: ${message(error)}`);
      await withWorkspace(workspaceId, async () => await this.prisma.knowledgeSource.delete({ where: { id: source.id } })).catch(() => undefined);
      throw new ServiceUnavailableException({ code: "upload_failed", field: "file", message: "The file could not be stored. Try again." });
    }
    await this.request(source.id, workspaceId);
    return view(source, 0);
  }

  /** The owner confirms the payment-plan figures; the file is re-indexed without the unconfirmed flag. */
  async confirmPaymentPlan(workspaceId: string, id: string): Promise<KnowledgeSourceView> {
    const source = await withWorkspace(workspaceId, async () => {
      const current = await this.prisma.knowledgeSource.findFirst({ where: { id, workspaceId, kind: "file" } });
      const config = current ? fileConfig(current.config) : null;
      if (!current || !config) throw new NotFoundException("File not found");
      if (!config.paymentPlanDraft?.lines.length) {
        throw new BadRequestException({ code: "no_payment_plan", field: null, message: "This file has no payment plan to confirm" });
      }
      return await this.prisma.knowledgeSource.update({
        where: { id },
        data: {
          config: { ...config, paymentPlanConfirmed: true } as unknown as Prisma.InputJsonObject,
          status: "queued",
          attempts: 0,
          nextAttemptAt: null,
          error: null,
        },
      });
    });
    await this.request(source.id, workspaceId);
    return view(source, 0);
  }

  /** Requeue a source that ended in error, including one that already used its automatic attempts. */
  async retry(workspaceId: string, id: string): Promise<KnowledgeSourceView> {
    const source = await withWorkspace(workspaceId, async () => {
      const current = await this.prisma.knowledgeSource.findFirst({ where: { id, workspaceId } });
      if (!current) throw new NotFoundException("Source not found");
      if (current.status !== "error") {
        throw new BadRequestException({ code: "not_failed", field: null, message: "Only a failed source can be retried" });
      }
      return await this.prisma.knowledgeSource.update({
        where: { id },
        data: { status: "queued", attempts: 0, nextAttemptAt: null, error: null },
      });
    });
    await this.request(source.id, workspaceId);
    return view(source, 0);
  }

  /** Set by the job runner once pg-boss is up. Until then the sweep picks queued sources up. */
  attach(sender: IngestSender | null) {
    this.sender = sender;
  }

  async request(sourceId: string, workspaceId: string, delaySeconds?: number): Promise<void> {
    const send = this.sender;
    if (!send) return;
    try {
      await send(sourceId, workspaceId, delaySeconds);
    } catch (error) {
      this.log.warn(`Knowledge job for ${sourceId} was not queued: ${message(error)}. The sweep will pick it up.`);
    }
  }

  async list(workspaceId: string): Promise<KnowledgeSourceView[]> {
    return withWorkspace(workspaceId, async () => {
      const sources = await this.prisma.knowledgeSource.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" } });
      const docs = await this.prisma.knowledgeDocument.findMany({
        where: { workspaceId, active: true },
        select: { sourceId: true, _count: { select: { chunks: true } } },
      });
      const counts = new Map(docs.map((doc) => [doc.sourceId, doc._count.chunks]));
      return sources.map((source) => view(source, counts.get(source.id) ?? 0));
    });
  }

  async createNote(workspaceId: string, input: { title?: unknown; text?: unknown }): Promise<KnowledgeSourceView> {
    const note = noteInput(input);
    const source = await withWorkspace(workspaceId, async () => {
      const caps = await this.capsFor(workspaceId);
      if (caps) {
        const count = await this.prisma.knowledgeSource.count({ where: { workspaceId } });
        if (count >= caps.sources) throw knowledgeLimit("sources", caps.sources);
      }
      return await this.prisma.knowledgeSource.create({
        data: { workspaceId, kind: "note", title: note.title, status: "queued", config: { text: note.text } },
      });
    });
    await this.request(source.id, workspaceId);
    return view(source, 0);
  }

  async updateNote(workspaceId: string, id: string, input: { title?: unknown; text?: unknown }): Promise<KnowledgeSourceView> {
    const note = noteInput(input);
    const source = await withWorkspace(workspaceId, async () => {
      const current = await this.prisma.knowledgeSource.findFirst({ where: { id, workspaceId, kind: "note" } });
      if (!current) throw new NotFoundException("Note not found");
      return await this.prisma.knowledgeSource.update({
        where: { id },
        data: { title: note.title, config: { text: note.text }, status: "queued", attempts: 0, nextAttemptAt: null, error: null },
      });
    });
    await this.request(source.id, workspaceId);
    return view(source, 0);
  }

  async remove(workspaceId: string, id: string): Promise<{ ok: true }> {
    const removed = await withWorkspace(workspaceId, async () => {
      const current = await this.prisma.knowledgeSource.findFirst({ where: { id, workspaceId }, select: { id: true, kind: true, config: true } });
      if (!current) throw new NotFoundException("Source not found");
      if (current.kind === "faq") {
        throw new BadRequestException({ code: "faq_source", field: null, message: "Edit the FAQ list instead of deleting its source" });
      }
      await this.prisma.knowledgeSource.delete({ where: { id } });
      const blocked = await this.prisma.knowledgeSource.findMany({
        where: { workspaceId, status: "error", error: "plan_limit" },
        select: { id: true },
      });
      for (const row of blocked) {
        await this.prisma.knowledgeSource.update({
          where: { id: row.id },
          data: { status: "queued", attempts: 0, nextAttemptAt: null, error: null },
        });
      }
      return { current, blocked: blocked.map((row) => row.id) };
    });
    const key = removed.current.kind === "file" ? fileConfig(removed.current.config)?.key : undefined;
    if (key && this.store) {
      await this.store.delete(key).catch((error: unknown) => this.log.warn(`Stored file for source ${id} was not deleted: ${message(error)}`));
    }
    for (const sourceId of removed.blocked) await this.request(sourceId, workspaceId);
    return { ok: true };
  }

  /** Called after any FAQ save. An unchanged list is a hash hit and never reaches the embeddings API. */
  async touchFaqs(workspaceId: string): Promise<void> {
    if (!productMode()) return;
    try {
      const id = await withWorkspace(workspaceId, async () => {
        const current = await this.prisma.knowledgeSource.findFirst({ where: { workspaceId, kind: "faq" }, select: { id: true } });
        if (current) {
          await this.prisma.knowledgeSource.update({ where: { id: current.id }, data: { status: "queued", attempts: 0, nextAttemptAt: null } });
          return current.id;
        }
        const created = await this.prisma.knowledgeSource.create({ data: { workspaceId, kind: "faq", title: "FAQ", status: "queued" } });
        return created.id;
      });
      await this.request(id, workspaceId);
    } catch (error) {
      this.log.warn(`FAQ knowledge source was not queued for workspace ${workspaceId}: ${message(error)}`);
    }
  }

  /** One-shot copy of `Workspace.faqs` into a `faq` source. Safe to run on every boot. */
  async migrateFaqs(): Promise<number> {
    if (!productMode()) return 0;
    const workspaces = await withSystemScope(
      async () => await this.prisma.workspace.findMany({ select: { id: true, faqs: true } }),
    );
    let created = 0;
    for (const workspace of workspaces) {
      if (!Array.isArray(workspace.faqs) || workspace.faqs.length === 0) continue;
      try {
        const made = await withWorkspace(workspace.id, async () => {
          const existing = await this.prisma.knowledgeSource.findFirst({ where: { workspaceId: workspace.id, kind: "faq" }, select: { id: true } });
          if (existing) return null;
          return await this.prisma.knowledgeSource.create({ data: { workspaceId: workspace.id, kind: "faq", title: "FAQ", status: "queued" } });
        });
        if (made) {
          created += 1;
          await this.request(made.id, workspace.id);
        }
      } catch (error) {
        this.log.warn(`FAQ migration skipped workspace ${workspace.id}: ${message(error)}`);
      }
    }
    return created;
  }

  /** Sources that need a job: queued, due for a retry, or stuck in a claim that outlived its worker. */
  async sweep(limit = 20): Promise<Array<{ sourceId: string; workspaceId: string }>> {
    const now = this.now();
    const recrawlBefore = new Date(now.getTime() - RECRAWL_AFTER_MS);
    const rows = await withSystemScope(
      async () =>
        await this.prisma.knowledgeSource.findMany({
          where: {
            OR: [
              { status: "queued", OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
              { status: "error", attempts: { lt: MAX_INGEST_ATTEMPTS }, nextAttemptAt: { lte: now } },
              { status: "syncing", updatedAt: { lt: new Date(now.getTime() - STALE_CLAIM_MS) } },
              { kind: "url", status: "ready", syncedAt: { lt: recrawlBefore } },
              { kind: "url", status: "partial", syncedAt: { lt: recrawlBefore } },
              { kind: "url", status: "error", nextAttemptAt: null, updatedAt: { lt: recrawlBefore } },
            ],
          },
          orderBy: { updatedAt: "asc" },
          take: limit,
          select: { id: true, workspaceId: true },
        }),
    );
    return rows.map((row) => ({ sourceId: row.id, workspaceId: row.workspaceId }));
  }

  async process(sourceId: string, workspaceId: string): Promise<IngestOutcome> {
    try {
      return await withWorkspace(workspaceId, async () => await this.run(sourceId, workspaceId));
    } catch (error) {
      this.log.warn(`Knowledge ingest ${sourceId} failed outside the source update: ${message(error)}`);
      try {
        await withWorkspace(workspaceId, async () => {
          const source = (await this.prisma.knowledgeSource.findFirst({ where: { id: sourceId, workspaceId } })) as { id: string; status?: string } | null;
          if (source && source.status !== "ready" && source.status !== "error" && source.status !== "partial") {
            await this.prisma.knowledgeSource.update({ where: { id: source.id }, data: { status: "error", error: "ingest_failed" } });
          }
        });
      } catch (updateError) {
        this.log.warn(`Knowledge ingest ${sourceId} could not record the failure: ${message(updateError)}`);
      }
      return { status: "error", code: "ingest_failed", retryInSeconds: null };
    }
  }

  private async run(sourceId: string, workspaceId: string): Promise<IngestOutcome> {
    const source = (await this.prisma.knowledgeSource.findFirst({ where: { id: sourceId, workspaceId } })) as SourceRow | null;
    if (!source) return { status: "missing" };
    if (source.kind === "url") return this.runCrawl(source);
    let input: IngestInput;
    try {
      input = await this.inputFor(source);
    } catch (error) {
      return this.fail(source, error);
    }
    const hash = sha256([source.kind, input.title, input.basis, EMBEDDING_MODEL, EMBEDDING_DIMS].join("\u0000"));
    if (source.contentHash === hash) {
      if (source.status !== "ready") {
        await this.prisma.knowledgeSource.update({ where: { id: source.id }, data: { status: "ready", error: null, attempts: 0, nextAttemptAt: null } });
      }
      return { status: "skipped", reason: "unchanged" };
    }
    if (!(await this.claim(source))) return { status: "skipped", reason: "busy" };
    try {
      const loaded = await input.load();
      const result = await this.index(source, { title: input.title, ...loaded }, hash);
      await this.prisma.knowledgeSource.update({
        where: { id: source.id },
        data: { status: "ready", error: null, contentHash: hash, syncedAt: this.now(), attempts: 0, nextAttemptAt: null },
      });
      return { status: "ready", chunks: result.chunks, embedded: result.embedded };
    } catch (error) {
      return this.fail(source, error);
    }
  }

  private async claim(source: SourceRow): Promise<boolean> {
    const claimed = await this.prisma.knowledgeSource.updateMany({
      where: {
        id: source.id,
        OR: [{ status: { not: "syncing" } }, { updatedAt: { lt: new Date(this.now().getTime() - STALE_CLAIM_MS) } }],
      },
      data: { status: "syncing" },
    });
    return claimed.count > 0;
  }

  /**
   * The content is only known after fetching, so a site is claimed first and hashed after.
   * An unchanged site still moves `syncedAt`, which is what the weekly re-crawl keys on.
   */
  private async runCrawl(source: SourceRow): Promise<IngestOutcome> {
    const config = siteConfig(source.config);
    if (!config) return this.fail(source, new IngestError("url_invalid", false));
    if (!(await this.claim(source))) return { status: "skipped", reason: "busy" };
    try {
      let result: CrawlResult;
      try {
        const caps = await this.capsFor(source.workspaceId);
        result = await this.crawler.crawl(config.url, caps?.crawlPages ?? DEFAULT_CRAWL_PAGES);
      } catch (error) {
        if (error instanceof CrawlError) throw new IngestError(error.code, error.retryable);
        throw error;
      }
      const text = crawlText(result.pages);
      const hash = sha256([source.kind, source.title, text, EMBEDDING_MODEL, EMBEDDING_DIMS].join("\u0000"));
      const nextConfig: SiteConfig = { url: config.url, pages: result.pages.length, warning: result.warning };
      const done = { status: "ready", error: null, syncedAt: this.now(), attempts: 0, nextAttemptAt: null, config: nextConfig as unknown as Prisma.InputJsonObject };
      if (source.contentHash === hash) {
        await this.prisma.knowledgeSource.update({ where: { id: source.id }, data: done });
        return { status: "skipped", reason: "unchanged" };
      }
      const indexed = await this.index(source, { title: source.title, text, unconfirmed: [] }, hash);
      if (indexed.partial) {
        const message = passageCapMessage(indexed.partial.kept, indexed.partial.total, indexed.partial.cap);
        await this.prisma.knowledgeSource.update({
          where: { id: source.id },
          data: { ...done, status: "partial", error: message, contentHash: hash },
        });
        return { status: "partial", chunks: indexed.chunks, embedded: indexed.embedded, message };
      }
      await this.prisma.knowledgeSource.update({ where: { id: source.id }, data: { ...done, contentHash: hash } });
      return { status: "ready", chunks: indexed.chunks, embedded: indexed.embedded };
    } catch (error) {
      return this.fail(source, error);
    }
  }

  private async inputFor(source: SourceRow): Promise<IngestInput> {
    const plain = (text: string): IngestInput => ({ title: source.title, basis: text, load: async () => ({ text, unconfirmed: [] }) });
    if (source.kind === "faq") {
      const workspace = await this.prisma.workspace.findUnique({ where: { id: source.workspaceId }, select: { faqs: true } });
      return plain(faqKnowledgeText(Array.isArray(workspace?.faqs) ? (workspace.faqs as unknown as FaqEntry[]) : []));
    }
    if (source.kind === "note") {
      const text = (source.config as { text?: unknown } | null)?.text;
      if (typeof text !== "string" || !text.trim()) throw new IngestError("No text found", false);
      return plain(text);
    }
    if (source.kind === "file") {
      const config = fileConfig(source.config);
      if (!config) throw new IngestError("unreadable_file", false);
      return {
        title: source.title,
        basis: `${config.sha256}:${config.paymentPlanConfirmed ? "confirmed" : "draft"}`,
        load: async () => await this.loadFile(source, config),
      };
    }
    throw new IngestError("unsupported_kind", false);
  }

  /** Downloads and extracts an upload. Payment-plan lines stay unconfirmed until the owner confirms them. */
  private async loadFile(source: SourceRow, config: FileConfig): Promise<{ text: string; unconfirmed: string[] }> {
    const store = this.store;
    if (!store) throw new IngestError("uploads_unavailable", true);
    let buffer: Buffer;
    try {
      buffer = await store.get(config.key);
    } catch (error) {
      if (error instanceof ObjectStoreError) throw new IngestError(error.code, error.retryable);
      throw error;
    }
    const type = detectFileType(buffer);
    if (!type) throw new IngestError("unsupported_file", false);
    let extracted;
    try {
      extracted = await extractFile(buffer, type);
    } catch (error) {
      throw new IngestError(error instanceof FileReadError ? error.code : "unreadable_file", false);
    }
    if (extracted.pages > MAX_FILE_PAGES) throw new IngestError("too_many_pages", false);
    let text = extracted.pageTexts.filter(Boolean).join("\n\n");
    if (extracted.scanned) {
      if (!this.scanned || extracted.pages > SCANNED_PAGE_CAP) throw new IngestError("No text found", false);
      const read = await this.scanned.readScannedPdf(buffer, config.fileName);
      await this.recordVisionCost(source, read);
      text = read.text.replace(/\r\n?/g, "\n").trim();
    }
    if (!text.trim()) throw new IngestError("No text found", false);
    const lines = paymentPlanLines(text);
    const draft = lines.length ? { lines } : null;
    if (JSON.stringify(draft) !== JSON.stringify(config.paymentPlanDraft ?? null)) {
      const confirmed = draft ? Boolean(config.paymentPlanConfirmed) && sameLines(config.paymentPlanDraft?.lines, lines) : false;
      await this.prisma.knowledgeSource.update({
        where: { id: source.id },
        data: { config: { ...config, paymentPlanDraft: draft, paymentPlanConfirmed: confirmed } as unknown as Prisma.InputJsonObject },
      });
      config = { ...config, paymentPlanDraft: draft, paymentPlanConfirmed: confirmed };
    }
    return { text, unconfirmed: config.paymentPlanConfirmed ? [] : lines };
  }

  private async recordVisionCost(source: SourceRow, read: { inputTokens: number; outputTokens: number; usd: number; model: string }) {
    try {
      await this.prisma.costEvent.create({
        data: {
          workspaceId: source.workspaceId,
          conversationId: null,
          kind: "llm",
          model: read.model,
          inputTokens: read.inputTokens,
          outputTokens: read.outputTokens,
          usd: read.usd,
          detail: "knowledge:vision",
        },
      });
    } catch (error) {
      this.log.warn(`Vision cost was not recorded for source ${source.id}: ${message(error)}`);
    }
  }

  /**
   * Room under the plan cap. Files, notes, and FAQs count ahead of crawled pages:
   * `priorityFree` ignores website chunks so a later upload can displace them.
   */
  private async passageRoom(source: SourceRow, planChunks: number): Promise<{ free: number; priorityFree: number }> {
    const others = await this.prisma.knowledgeChunk.count({
      where: { workspaceId: source.workspaceId, document: { sourceId: { not: source.id }, active: true } },
    });
    const urlIds = await this.urlSourceIds(source);
    const crawled = urlIds.length
      ? await this.prisma.knowledgeChunk.count({
          where: { workspaceId: source.workspaceId, document: { sourceId: { in: urlIds }, active: true } },
        })
      : 0;
    const priority = Math.max(0, others - crawled);
    return {
      free: Math.max(0, planChunks - others),
      priorityFree: Math.max(0, planChunks - priority),
    };
  }

  private async urlSourceIds(source: SourceRow): Promise<string[]> {
    const rows = await this.prisma.knowledgeSource.findMany({
      where: { workspaceId: source.workspaceId, kind: "url", id: { not: source.id } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** Tail passages of other website crawls, highest ordinal first, so a file or note can take their slots. */
  private async crawledChunkIds(source: SourceRow, take: number): Promise<string[]> {
    if (take <= 0) return [];
    const urlIds = await this.urlSourceIds(source);
    if (!urlIds.length) return [];
    const docs = await this.prisma.knowledgeDocument.findMany({
      where: { workspaceId: source.workspaceId, sourceId: { in: urlIds }, active: true },
      select: { id: true },
    });
    const docIds = docs.map((doc) => doc.id);
    if (!docIds.length) return [];
    const chunks = await this.prisma.knowledgeChunk.findMany({
      where: { workspaceId: source.workspaceId, documentId: { in: docIds } },
      orderBy: { ordinal: "desc" },
      take,
      select: { id: true },
    });
    return chunks.map((chunk) => chunk.id);
  }

  /** Trial caps when the workspace row is missing, so a failed lookup never opens a paid cap. */
  private async capsFor(workspaceId: string) {
    if (!productMode()) return null;
    const find = this.prisma.workspace?.findUnique;
    if (typeof find !== "function") return knowledgeCaps();
    const row = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { plan: true, founding: true, billingStatus: true },
    });
    return knowledgeCaps(row);
  }

  private async index(
    source: SourceRow,
    input: { title: string; text: string; unconfirmed: string[] },
    hash: string,
  ): Promise<{ chunks: number; embedded: number; partial?: { kept: number; total: number; cap: number } }> {
    let drafts = chunkKnowledge(input.text);
    if (drafts.length === 0 && source.kind !== "faq") throw new IngestError("No text found", false);
    const caps = await this.capsFor(source.workspaceId);
    let partial: { kept: number; total: number; cap: number } | undefined;
    let evictIds: string[] = [];
    if (caps) {
      const room = await this.passageRoom(source, caps.chunks);
      if (source.kind === "url") {
        const allowed = Math.min(websitePassageCap(caps.chunks), room.free);
        if (drafts.length > allowed) {
          if (allowed <= 0) throw new IngestError("plan_limit", false);
          const total = drafts.length;
          drafts = drafts.slice(0, allowed);
          partial = { kept: drafts.length, total, cap: caps.chunks };
        }
      } else if (drafts.length > room.priorityFree) {
        throw new IngestError("plan_limit", false);
      } else if (drafts.length > room.free) {
        const overflow = drafts.length - room.free;
        evictIds = await this.crawledChunkIds(source, overflow);
        if (evictIds.length < overflow) throw new IngestError("plan_limit", false);
      }
    }
    const unconfirmed = unconfirmedMarkers(input.unconfirmed, drafts);
    const hashes = drafts.map((draft) => sha256(draft.text));
    const uniqueHashes = [...new Set(hashes)];
    const cached = await this.vectors.existing(source.workspaceId, uniqueHashes);
    for (const key of uniqueHashes) {
      if (cached.has(key)) continue;
      const remembered = rememberedEmbedding(source.workspaceId, key);
      if (remembered) cached.set(key, remembered);
    }
    const missing = uniqueHashes.filter((key) => !cached.has(key));
    const textByHash = new Map(drafts.map((draft, index) => [hashes[index]!, draft.text]));

    let written: Array<{ id: string; contentHash: string }> = [];
    const write = async (tx: PrismaService) => {
      if (evictIds.length) {
        await tx.knowledgeChunk.deleteMany({ where: { workspaceId: source.workspaceId, id: { in: evictIds } } });
      }
      const previous = await tx.knowledgeDocument.findMany({ where: { sourceId: source.id, workspaceId: source.workspaceId }, select: { id: true, version: true } });
      const version = previous.reduce((max, doc) => Math.max(max, doc.version), 0) + 1;
      if (previous.length) {
        await tx.knowledgeChunk.deleteMany({ where: { workspaceId: source.workspaceId, documentId: { in: previous.map((doc) => doc.id) } } });
        await tx.knowledgeDocument.updateMany({ where: { sourceId: source.id, workspaceId: source.workspaceId }, data: { active: false } });
      }
      const language = documentLanguage(input.text);
      const document = await tx.knowledgeDocument.create({
        data: {
          sourceId: source.id,
          workspaceId: source.workspaceId,
          version,
          title: input.title,
          language,
          text: input.text,
          contentHash: hash,
          embeddingModel: EMBEDDING_MODEL,
          embeddingDims: EMBEDDING_DIMS,
          active: true,
        },
      });
      const rows = drafts.map((draft, index) => ({
        id: randomUUID(),
        documentId: document.id,
        workspaceId: source.workspaceId,
        ordinal: draft.ordinal,
        text: draft.text,
        textNorm: draft.textNorm,
        contentHash: hashes[index]!,
        tokenCount: draft.tokenCount,
        meta: {
          sourceId: source.id,
          title: input.title,
          language,
          ...(unconfirmed.some((line) => draft.textNorm.includes(line)) ? { unconfirmed: true } : {}),
        } as Prisma.InputJsonObject,
      }));
      if (rows.length) await tx.knowledgeChunk.createMany({ data: rows });
      written = rows.map((row) => ({ id: row.id, contentHash: row.contentHash }));
      const known = written.filter((row) => cached.has(row.contentHash));
      if (known.length) {
        await this.vectors.write(
          tx,
          source.workspaceId,
          known.map((row) => ({ id: row.id, vector: cached.get(row.contentHash)! })),
        );
      }
    };
    if (typeof this.prisma.$transaction === "function") {
      await this.prisma.$transaction(async (tx) => await write(tx as unknown as PrismaService), { timeout: 60_000 });
    } else {
      await write(this.prisma);
    }

    let tokens = 0;
    const fresh = new Map<string, number[]>();
    for (let start = 0; start < missing.length; start += EMBED_BATCH) {
      const batch = missing.slice(start, start + EMBED_BATCH);
      const result = await this.embedder.embed(batch.map((key) => textByHash.get(key)!));
      if (result.vectors.length !== batch.length) throw new EmbeddingError("embedding_shape", true);
      batch.forEach((key, index) => {
        const vector = result.vectors[index]!;
        fresh.set(key, vector);
        cached.set(key, vector);
        rememberEmbedding(source.workspaceId, key, vector);
      });
      tokens += result.inputTokens;
    }
    if (tokens > 0) await this.recordCost(source, tokens);
    const freshRows = written.filter((row) => fresh.has(row.contentHash));
    if (freshRows.length) {
      await this.vectors.write(
        this.prisma,
        source.workspaceId,
        freshRows.map((row) => ({ id: row.id, vector: fresh.get(row.contentHash)! })),
      );
    }
    return { chunks: drafts.length, embedded: missing.length, ...(partial ? { partial } : {}) };
  }

  private async recordCost(source: SourceRow, tokens: number) {
    try {
      await this.prisma.costEvent.create({
        data: {
          workspaceId: source.workspaceId,
          conversationId: null,
          kind: "embedding",
          model: EMBEDDING_MODEL,
          inputTokens: tokens,
          usd: embeddingCostUsd(tokens),
          detail: `knowledge:${source.kind}`,
        },
      });
    } catch (error) {
      this.log.warn(`Embedding cost was not recorded for source ${source.id}: ${message(error)}`);
    }
  }

  private async fail(source: SourceRow, error: unknown): Promise<IngestOutcome> {
    const known = error instanceof IngestError || error instanceof EmbeddingError;
    const code = (known ? error.message : "ingest_failed").slice(0, ERROR_MAX);
    const retryable = known ? error.retryable : true;
    const attempts = source.attempts + 1;
    const retryInSeconds = retryable && attempts < MAX_INGEST_ATTEMPTS ? retryDelaySeconds(attempts) : null;
    if (!known) this.log.warn(`Knowledge ingest ${source.id} failed: ${message(error)}`);
    try {
      await this.prisma.knowledgeSource.update({
        where: { id: source.id },
        data: {
          status: "error",
          error: code,
          attempts,
          nextAttemptAt: retryInSeconds === null ? null : new Date(this.now().getTime() + retryInSeconds * 1000),
        },
      });
    } catch (updateError) {
      this.log.warn(`Knowledge source ${source.id} error state was not saved: ${message(updateError)}`);
    }
    return { status: "error", code, retryInSeconds };
  }
}

function noteInput(input: { title?: unknown; text?: unknown }): { title: string; text: string } {
  const title = typeof input.title === "string" ? input.title.replace(/\s+/g, " ").trim() : "";
  const text = typeof input.text === "string" ? input.text.replace(/\r\n?/g, "\n").trim() : "";
  if (!title || title.length > MAX_SOURCE_TITLE) {
    throw new BadRequestException({ code: "invalid_title", field: "title", limit: MAX_SOURCE_TITLE, message: `Title must be 1 to ${MAX_SOURCE_TITLE} characters` });
  }
  if (!text) throw new BadRequestException({ code: "text_required", field: "text", message: "Add the note text" });
  if (text.length > MAX_NOTE_CHARS) {
    throw new BadRequestException({ code: "text_too_long", field: "text", limit: MAX_NOTE_CHARS, message: `Notes are limited to ${MAX_NOTE_CHARS} characters` });
  }
  return { title, text };
}

function view(
  source: { id: string; kind: string; status: string; title: string; error: string | null; syncedAt: Date | null; updatedAt: Date; config: unknown },
  chunks: number,
): KnowledgeSourceView {
  const text = source.kind === "note" ? (source.config as { text?: unknown } | null)?.text : undefined;
  const file = source.kind === "file" ? fileConfig(source.config) : null;
  const site = source.kind === "url" ? siteConfig(source.config) : null;
  return {
    id: source.id,
    kind: source.kind as KnowledgeKind,
    status: source.status as KnowledgeStatus,
    title: source.title,
    error: source.error,
    syncedAt: source.syncedAt ? source.syncedAt.toISOString() : null,
    updatedAt: source.updatedAt.toISOString(),
    chunks,
    ...(typeof text === "string" ? { text } : {}),
    ...(file
      ? {
          file: { name: file.fileName, pages: file.pages, bytes: file.bytes, scanned: file.scanned },
          paymentPlan: file.paymentPlanDraft?.lines.length ? { lines: file.paymentPlanDraft.lines, confirmed: Boolean(file.paymentPlanConfirmed) } : null,
        }
      : {}),
    ...(site ? { site: { url: site.url, pages: site.pages ?? null, warning: site.warning ?? null } } : {}),
  };
}

function siteConfig(config: unknown): SiteConfig | null {
  if (!config || typeof config !== "object" || Array.isArray(config)) return null;
  const row = config as Partial<SiteConfig>;
  if (typeof row.url !== "string" || !row.url.startsWith("https://")) return null;
  return {
    url: row.url,
    ...(typeof row.pages === "number" ? { pages: row.pages } : {}),
    ...(row.warning === "page_cap" || row.warning === "time_cap" ? { warning: row.warning } : {}),
  };
}

function fileConfig(config: unknown): FileConfig | null {
  if (!config || typeof config !== "object" || Array.isArray(config)) return null;
  const row = config as Partial<FileConfig>;
  if (typeof row.key !== "string" || typeof row.sha256 !== "string") return null;
  const lines = Array.isArray(row.paymentPlanDraft?.lines) ? row.paymentPlanDraft.lines.filter((line): line is string => typeof line === "string") : [];
  return {
    key: row.key,
    fileName: typeof row.fileName === "string" ? row.fileName : "document",
    mimeType: typeof row.mimeType === "string" ? row.mimeType : FILE_MIME.pdf,
    bytes: typeof row.bytes === "number" ? row.bytes : 0,
    pages: typeof row.pages === "number" ? row.pages : 0,
    sha256: row.sha256,
    scanned: row.scanned === true,
    paymentPlanDraft: lines.length ? { lines } : null,
    paymentPlanConfirmed: row.paymentPlanConfirmed === true,
  };
}

function sameLines(a: readonly string[] | undefined, b: readonly string[]): boolean {
  return Boolean(a) && a!.length === b.length && a!.every((line, index) => line === b[index]);
}

/**
 * Search-form markers for unconfirmed payment-plan lines. A line the chunker split
 * still marks its chunk through the line's opening words.
 */
function unconfirmedMarkers(lines: readonly string[], drafts: ReadonlyArray<{ textNorm: string }>): string[] {
  const markers: string[] = [];
  for (const line of lines) {
    const folded = searchText(line);
    if (!folded) continue;
    if (drafts.some((draft) => draft.textNorm.includes(folded))) markers.push(folded);
    else markers.push(folded.slice(0, 30));
  }
  return markers;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "error";
}
