import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { NotFoundException, UnauthorizedException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { EMBEDDING_DIMS } from "@sabbaq/core";
import { PgVectorStore } from "../src/knowledge-ingest";
import { searchKnowledge, type QueryEmbedder, type RawQueryClient } from "../src/knowledge-search";
import { lookupTenantOwner } from "../src/prisma.service";
import { withSystemScope, withWorkspace } from "../src/workspace-scope";

const previousMode = process.env.PRODUCT_MODE;
const SRC = new URL("../src/", import.meta.url);
const TEST = new URL("./", import.meta.url);

/**
 * Production raw SQL. Prisma does not add workspaceId inside $queryRaw.
 * `tenant` statements bind the workspace themselves. `system` statements
 * do not read a tenant table: locks, the health check, and rate-limit counters.
 */
const PRODUCTION = [
  { file: "desk.service.ts", calls: 1, scope: "system", marker: "pg_try_advisory_xact_lock" },
  { file: "billing.ts", calls: 3, scope: "system", marker: "pg_advisory_xact_lock" },
  { file: "knowledge-ingest.ts", calls: 2, scope: "tenant", marker: '"workspaceId"' },
  { file: "prisma.service.ts", calls: 1, scope: "tenant", marker: 'AND "workspaceId" = $2' },
  { file: "rate-limit.ts", calls: 3, scope: "system", marker: '"RateLimitCounter"' },
  { file: "knowledge-search.ts", calls: 2, scope: "tenant", marker: 'c."workspaceId" = $1' },
  { file: "admin/system.controller.ts", calls: 1, scope: "system", marker: "SELECT 1" },
] as const;

const TENANT_TABLES = [
  "Agent",
  "Listing",
  "Conversation",
  "Message",
  "CostEvent",
  "WhatsAppConnection",
  "WhatsAppTemplate",
  "User",
  "AuthToken",
  "OnboardingState",
  "AnalyticsEvent",
  "KnowledgeSource",
  "KnowledgeDocument",
  "KnowledgeChunk",
  "BillingCharge",
  "UsageNotice",
  "MailLog",
  "ConsentEvent",
  "InboundEmail",
  "CrmDelivery",
];

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...walk(path));
    else if (name.endsWith(".ts")) found.push(path);
  }
  return found;
}

/** One call per line. Type signatures and `typeof` checks are not calls. */
function rawCallCount(source: string): number {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  return stripped.split("\n").filter((line) => {
    if (!/\$(?:query|execute)Raw(?:Unsafe)?/.test(line)) return false;
    if (/\btypeof\b/.test(line)) return false;
    if (/^\s*\$/.test(line)) return false;
    if (/\$(?:query|execute)Raw(?:Unsafe)?\?:/.test(line)) return false;
    return true;
  }).length;
}

describe("raw SQL workspace scope", () => {
  it("lists every production raw call and keeps tenant SQL on workspaceId", () => {
    const files = walk(SRC.pathname).filter((path) => !path.endsWith(`${join("src", "app.module.ts")}`));
    const counts = new Map<string, number>();
    for (const path of files) {
      const count = rawCallCount(readFileSync(path, "utf8"));
      if (count > 0) counts.set(path.slice(SRC.pathname.length), count);
    }
    expect([...counts.keys()].sort()).toEqual(PRODUCTION.map((row) => row.file).sort());
    for (const row of PRODUCTION) {
      const source = readFileSync(new URL(row.file, SRC), "utf8");
      expect(rawCallCount(source), row.file).toBe(row.calls);
      expect(source).toContain(row.marker);
      if (row.scope === "tenant") {
        expect(source).toContain('"workspaceId"');
      }
    }
    const search = readFileSync(new URL("knowledge-search.ts", SRC), "utf8");
    expect(search.match(/"workspaceId" = \$1/g)?.length).toBeGreaterThanOrEqual(3);
    const owners = readFileSync(new URL("prisma.service.ts", SRC), "utf8");
    expect(owners.match(/AND "workspaceId" = \$2/g)?.length).toBe(3);
    const passthrough = readFileSync(new URL("app.module.ts", SRC), "utf8");
    expect(passthrough).not.toMatch(/FROM "|UPDATE "|INSERT |DELETE /);
  });

  it("keeps the chunk read in the scope integration on workspaceId", () => {
    const source = readFileSync(new URL("product-scope.integration.test.ts", TEST), "utf8");
    expect(source).toContain('FROM "KnowledgeChunk" WHERE id = ${chunk.id} AND "workspaceId" = ${northId}');
    for (const table of TENANT_TABLES) {
      const bare = new RegExp(`FROM "${table}"(?![\\s\\S]{0,200}"workspaceId")`);
      expect(bare.test(source), table).toBe(false);
    }
  });

  it("refuses a knowledge search for another workspace or with no scope", async () => {
    process.env.PRODUCT_MODE = "1";
    const calls: string[] = [];
    const db: RawQueryClient = {
      $queryRawUnsafe: async (sql) => {
        calls.push(sql);
        return [];
      },
    };
    const embedder: QueryEmbedder = { embedQuery: async () => ({ vector: Array.from({ length: EMBEDDING_DIMS }, () => 0.1), inputTokens: 1 }) };
    await expect(searchKnowledge(db, embedder, "ws-b", "fees")).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(withWorkspace("ws-a", async () => await searchKnowledge(db, embedder, "ws-b", "fees"))).rejects.toBeInstanceOf(NotFoundException);
    expect(calls).toEqual([]);
    await withWorkspace("ws-a", async () => await searchKnowledge(db, embedder, "ws-a", "fees"));
    await withSystemScope(async () => await searchKnowledge(db, embedder, "ws-b", "fees"));
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((sql) => sql.includes('c."workspaceId" = $1'))).toBe(true);
  });

  it("refuses a vector read or write outside the signed workspace", async () => {
    process.env.PRODUCT_MODE = "1";
    const queries: string[] = [];
    const db = {
      $queryRaw: async (strings: TemplateStringsArray) => {
        queries.push(strings.join("?"));
        return [];
      },
      $executeRaw: async (strings: TemplateStringsArray) => {
        queries.push(strings.join("?"));
        return 1;
      },
    };
    const store = new PgVectorStore(db as never);
    await expect(store.existing("ws-b", ["hash"])).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(withWorkspace("ws-a", async () => await store.existing("ws-b", ["hash"]))).rejects.toBeInstanceOf(NotFoundException);
    await expect(withWorkspace("ws-a", async () => await store.write(db as never, "ws-b", []))).rejects.toBeInstanceOf(NotFoundException);
    expect(queries).toEqual([]);
    await withWorkspace("ws-a", async () => await store.existing("ws-a", ["hash"]));
    expect(queries.some((sql) => sql.includes('"workspaceId"'))).toBe(true);
  });

  it("does not return another workspace's row from the owner lookup", async () => {
    process.env.PRODUCT_MODE = "1";
    const owners = new Map([
      ["conv-a", "ws-a"],
      ["conv-b", "ws-b"],
    ]);
    const queries: Array<{ sql: string; id: unknown; workspaceId: unknown }> = [];
    const tx = {
      $queryRawUnsafe: async (sql: string, id: unknown, workspaceId: unknown) => {
        queries.push({ sql, id, workspaceId });
        if (!sql.includes('AND "workspaceId" = $2')) {
          return owners.has(String(id)) ? [{ id: String(id) }] : [];
        }
        return owners.get(String(id)) === workspaceId ? [{ id: String(id) }] : [];
      },
    };
    const foreign = { where: { id: "conv-b", workspaceId: "ws-b" }, select: { id: true } };
    await expect(withWorkspace("ws-a", async () => await lookupTenantOwner(tx, "Conversation", "findFirst", foreign))).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(queries).toEqual([]);
    const missed = await withWorkspace("ws-a", async () =>
      await lookupTenantOwner(tx, "Conversation", "findFirst", {
        where: { id: "conv-b", workspaceId: "ws-a" },
        select: { id: true },
      }),
    );
    expect(missed).toBeNull();
    const own = await withWorkspace("ws-a", async () =>
      await lookupTenantOwner(tx, "Conversation", "findFirst", {
        where: { id: "conv-a", workspaceId: "ws-a" },
        select: { id: true },
      }),
    );
    expect(own).toEqual({ id: "conv-a" });
    expect(queries.every((query) => query.sql.includes('AND "workspaceId" = $2') && query.workspaceId === "ws-a")).toBe(true);
    await expect(lookupTenantOwner(tx, "Conversation", "findFirst", foreign)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
