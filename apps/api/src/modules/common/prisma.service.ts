import { AsyncLocalStorage } from "async_hooks";
import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { isDraining } from "./drain-flag";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client";
import { assertTenantRawWorkspace } from "../workspace/raw-sql-scope";
import { runScopedOperation, type QueryArgs } from "../workspace/workspace-scope";

/**
 * The interactive transaction client, while a `$transaction` callback is running.
 * Parent checks must read through this client: the base client is a different
 * connection and cannot see rows created in the same transaction.
 */
type TransactionRaw = {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
};

const transactionStorage = new AsyncLocalStorage<TransactionRaw>();

/**
 * Flat `{ id, workspaceId }` lookups used to prove a parent row belongs to the
 * signed workspace. The table name is this map, never caller input. Raw SQL on
 * the transaction client does not re-enter the query extension.
 */
const OWNER_LOOKUP_SQL: Record<string, string> = {
  KnowledgeSource: `SELECT id FROM "KnowledgeSource" WHERE id = $1 AND "workspaceId" = $2 LIMIT 1`,
  KnowledgeDocument: `SELECT id FROM "KnowledgeDocument" WHERE id = $1 AND "workspaceId" = $2 LIMIT 1`,
  Conversation: `SELECT id FROM "Conversation" WHERE id = $1 AND "workspaceId" = $2 LIMIT 1`,
};

/**
 * The transaction client's owner check. Returns undefined when this read is not
 * a flat `{ id, workspaceId }` lookup, null when the row is not in that workspace,
 * and the id when it is. A signed workspace cannot read another workspace's row.
 */
export async function lookupTenantOwner(
  tx: TransactionRaw,
  target: string,
  operation: "findFirst" | "findUnique",
  args: QueryArgs,
): Promise<{ id: string } | null | undefined> {
  const sql = OWNER_LOOKUP_SQL[target];
  const lookup = operation === "findFirst" ? flatOwnerLookup(args) : null;
  if (!sql || !lookup) return undefined;
  assertTenantRawWorkspace(lookup.workspaceId);
  const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(sql, lookup.id, lookup.workspaceId);
  return rows[0] ?? null;
}

function flatOwnerLookup(args: QueryArgs): { id: string; workspaceId: string } | null {
  const where = args.where;
  if (!where || args.include) return null;
  const keys = Object.keys(where);
  if (keys.length !== 2 || typeof where.id !== "string" || !where.id || typeof where.workspaceId !== "string" || !where.workspaceId) {
    return null;
  }
  const select = args.select;
  if (!select || typeof select !== "object" || Array.isArray(select)) return null;
  const selected = select as Record<string, unknown>;
  if (Object.keys(selected).length !== 1 || selected.id !== true) return null;
  return { id: where.id, workspaceId: where.workspaceId };
}

const DELEGATES = [
  "settings",
  "workspace",
  "whatsAppTemplate",
  "user",
  "authToken",
  "whatsAppConnection",
  "agent",
  "listing",
  "conversation",
  "message",
  "costEvent",
  "demoRequest",
  "webhookEvent",
  "onboardingState",
  "analyticsEvent",
  "knowledgeSource",
  "knowledgeDocument",
  "knowledgeChunk",
  "billingCharge",
  "usageNotice",
  "mailLog",
  "consentEvent",
  "inboundEmail",
] as const;

const DELEGATE_BY_MODEL: Record<string, (typeof DELEGATES)[number]> = {
  Settings: "settings",
  Workspace: "workspace",
  WhatsAppTemplate: "whatsAppTemplate",
  User: "user",
  AuthToken: "authToken",
  WhatsAppConnection: "whatsAppConnection",
  Agent: "agent",
  Listing: "listing",
  Conversation: "conversation",
  Message: "message",
  CostEvent: "costEvent",
  DemoRequest: "demoRequest",
  WebhookEvent: "webhookEvent",
  OnboardingState: "onboardingState",
  AnalyticsEvent: "analyticsEvent",
  KnowledgeSource: "knowledgeSource",
  KnowledgeDocument: "knowledgeDocument",
  KnowledgeChunk: "knowledgeChunk",
  BillingCharge: "billingCharge",
  UsageNotice: "usageNotice",
  MailLog: "mailLog",
  ConsentEvent: "consentEvent",
  InboundEmail: "inboundEmail",
};

type ModelDelegate = {
  findFirst?: (args: QueryArgs) => Promise<unknown>;
  findUnique?: (args: QueryArgs) => Promise<unknown>;
};

function extensionFor(originals: Record<string, ModelDelegate>) {
  return {
    name: "workspaceScope",
    query: {
      $allModels: {
        async $allOperations({
          model,
          operation,
          args,
          query,
        }: {
          model: string;
          operation: string;
          args: QueryArgs;
          query: (args: QueryArgs) => Promise<unknown>;
        }) {
          return runScopedOperation({
            model,
            operation,
            args,
            query,
            read: async (target, op, readArgs) => {
              const tx = transactionStorage.getStore();
              if (tx) {
                const owned = await lookupTenantOwner(tx, target, op, readArgs);
                if (owned !== undefined) return owned;
              }
              const delegate = originals[DELEGATE_BY_MODEL[target] ?? ""];
              const fn = delegate?.[op];
              if (!fn) return Promise.reject(new Error("Workspace scope could not read " + target));
              return fn(readArgs);
            },
          });
        },
      },
    },
  };
}

function bindTransactionScope(client: PrismaClient): void {
  const run = client.$transaction.bind(client) as (arg: unknown, options?: unknown) => Promise<unknown>;
  const wrapped = ((arg: unknown, options?: unknown) => {
    if (typeof arg !== "function") return run(arg, options);
    return run(async (tx: TransactionRaw) => transactionStorage.run(tx, async () => await arg(tx)), options);
  }) as PrismaClient["$transaction"];
  Object.defineProperty(client, "$transaction", { configurable: true, value: wrapped });
}

function scopedClient(base: PrismaClient): PrismaClient {
  const originals: Record<string, ModelDelegate> = {};
  const raw = base as unknown as Record<string, ModelDelegate>;
  for (const name of DELEGATES) originals[name] = raw[name];
  const extended = base.$extends(extensionFor(originals)) as unknown as PrismaClient;
  bindTransactionScope(extended);
  return extended;
}

/**
 * Prisma reads `connection_limit` from DATABASE_URL. When the parameter is absent
 * the API uses 10 so webhook workers and request handlers are not stuck on the
 * default pool. pg-boss keeps a separate pool and is not given this parameter.
 */
export function withPrismaPoolLimit(databaseUrl: string, limit = 10): string {
  const url = databaseUrl.trim();
  if (!url || /(?:\?|&)connection_limit=/.test(url)) return url;
  const size = Number.isInteger(limit) && limit > 0 ? limit : 10;
  return `${url}${url.includes("?") ? "&" : "?"}connection_limit=${size}`;
}

/**
 * Prisma ORM 7 connects through a driver adapter. `connection_limit` is a Prisma
 * parameter, so it is applied as the `pg` pool max and removed from the URL.
 * A `schema` parameter is passed to the adapter instead of `pg`.
 */
export function prismaAdapter(databaseUrl: string): PrismaPg {
  const limited = databaseUrl ? withPrismaPoolLimit(databaseUrl) : "postgres://127.0.0.1:5432/postgres";
  const url = new URL(limited);
  const limit = Number(url.searchParams.get("connection_limit") ?? "10");
  const schema = url.searchParams.get("schema") ?? undefined;
  for (const key of ["connection_limit", "pool_timeout", "socket_timeout", "pgbouncer", "statement_cache_size", "schema"]) {
    url.searchParams.delete(key);
  }
  const max = Number.isInteger(limit) && limit > 0 ? limit : 10;
  return new PrismaPg({ connectionString: url.toString(), max }, schema ? { schema } : undefined);
}

/** Used by the listings CLI, which does not boot Nest. */
export function createScopedPrisma(): PrismaClient {
  const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
  return scopedClient(new PrismaClient({ adapter: prismaAdapter(databaseUrl) }));
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
    super({ adapter: prismaAdapter(databaseUrl) });
    const extended = scopedClient(this);
    const models = extended as unknown as Record<string, unknown>;
    for (const name of DELEGATES) {
      Object.defineProperty(this, name, {
        configurable: true,
        enumerable: true,
        get() {
          return models[name];
        },
      });
    }
    Object.defineProperty(this, "$transaction", {
      configurable: true,
      value: extended.$transaction.bind(extended),
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    if (isDraining()) return;
    await this.$disconnect();
  }
}
