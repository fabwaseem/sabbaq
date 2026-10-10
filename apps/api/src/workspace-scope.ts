import { AsyncLocalStorage } from "async_hooks";
import { NotFoundException, UnauthorizedException } from "@nestjs/common";
import { productMode } from "@sabbaq/core";

/**
 * Product-mode tenancy guard for Prisma.
 *
 * Postgres row-level security would need a session variable on every pooled
 * connection, and a repository wrapper is easy to skip with a direct query.
 * A Prisma query extension sees every model call. Demo mode (PRODUCT_MODE
 * unset) returns the original query unchanged, so the sales demo is untouched.
 *
 * The signed session's workspace is stored in AsyncLocalStorage. A tenant
 * query with no scope throws. System scope is an explicit opt-in for the few
 * lookups that have to run before a workspace is known (login, webhook
 * routing, superadmin workspace list, scheduler enumeration).
 *
 * WebhookEvent is not a tenant model. The row is inserted before
 * phone_number_id is resolved, and the superadmin dead-letter list reads
 * across workspaces. The worker calls withWorkspace only when it touches
 * brokerage rows.
 */

export type WorkspaceScope =
  | { kind: "workspace"; workspaceId: string }
  | { kind: "system" };

const storage = new AsyncLocalStorage<WorkspaceScope>();

const TENANT_MODELS = new Set([
  "Agent",
  "Listing",
  "Conversation",
  "CostEvent",
  "WhatsAppConnection",
  "WhatsAppTemplate",
  "User",
  "AuthToken",
  "Message",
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
]);

const LIST_OPS = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "count",
  "aggregate",
  "groupBy",
  "updateMany",
  "updateManyAndReturn",
  "deleteMany",
]);

const UNIQUE_OPS = new Set(["findUnique", "findUniqueOrThrow", "update", "delete", "upsert"]);

const CREATE_OPS = new Set(["create", "createMany", "createManyAndReturn"]);

/** Insert-only. A future retention job can delete under system scope, which returns before this set is checked. */
const CONSENT_MUTATIONS = new Set([
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
  "upsert",
]);

export interface QueryArgs {
  where?: Record<string, unknown>;
  data?: Record<string, unknown> | Array<Record<string, unknown>>;
  include?: unknown;
  select?: unknown;
  orderBy?: unknown;
  take?: number;
  skip?: number;
  cursor?: unknown;
  distinct?: unknown;
  by?: unknown;
  create?: Record<string, unknown>;
  update?: Record<string, unknown>;
}

export type ScopedRead = (model: string, operation: "findFirst" | "findUnique", args: QueryArgs) => Promise<unknown>;

export function currentWorkspaceScope(): WorkspaceScope | undefined {
  return storage.getStore();
}

/**
 * Await the callback inside AsyncLocalStorage.
 *
 * Prisma queries are lazy. `withSystemScope(() => prisma.x.findMany())` used to
 * return that thenable, and the query ran only after `run()` had popped the
 * scope, so product mode threw "Workspace required". The await below consumes
 * the thenable while the scope is still bound. Empty-workspace and cross-workspace
 * checks stay synchronous so callers can still catch them without awaiting.
 */
export function withWorkspace<T>(workspaceId: string, fn: () => T): Promise<Awaited<T>> {
  const id = workspaceId.trim();
  if (!id) throw new UnauthorizedException("Workspace required");
  const current = storage.getStore();
  if (current?.kind === "workspace" && current.workspaceId !== id) {
    throw new NotFoundException("Not found");
  }
  return storage.run({ kind: "workspace", workspaceId: id }, async (): Promise<Awaited<T>> => await fn());
}

/** Cross-workspace on purpose. Callers must still name the rows they touch. */
export function withSystemScope<T>(fn: () => T): Promise<Awaited<T>> {
  return storage.run({ kind: "system" }, async (): Promise<Awaited<T>> => await fn());
}

/**
 * Line numbers where a production callback is not `async`.
 * A non-async callback can return a lazy Prisma query that runs after the scope ends.
 */
export function scopeCallbackProblems(source: string): number[] {
  const stripped = source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/\/\/.*$/gm, "");
  const problems: number[] = [];
  const re = /\bwith(?:SystemScope|Workspace)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(stripped))) {
    let cursor = match.index + match[0].length;
    if (match[0].includes("Workspace")) {
      const comma = stripped.indexOf(",", cursor);
      if (comma === -1) {
        problems.push(lineAt(stripped, match.index));
        continue;
      }
      cursor = comma + 1;
    }
    const rest = stripped.slice(cursor).trimStart();
    if (!rest.startsWith("async")) problems.push(lineAt(stripped, match.index));
  }
  return problems;
}

function lineAt(source: string, index: number): number {
  return source.slice(0, index).split("\n").length;
}

export async function runScopedOperation(input: {
  model: string;
  operation: string;
  args: QueryArgs;
  query: (args: QueryArgs) => Promise<unknown>;
  read: ScopedRead;
}): Promise<unknown> {
  const args = input.args ?? {};
  if (!productMode()) return input.query(args);
  if (input.model === "DemoRequest") return input.query(args);
  if (input.model === "Settings") throw new UnauthorizedException("Workspace required");

  const scope = currentWorkspaceScope();
  if (input.model === "Workspace") return scopeWorkspace(input, args, scope);
  if (!TENANT_MODELS.has(input.model)) return input.query(args);
  if (!scope) throw new UnauthorizedException("Workspace required");
  if (scope.kind === "system") return input.query(args);
  if (input.model === "Message") return scopeMessage(input, args, scope.workspaceId);
  if (input.model === "ConsentEvent" && CONSENT_MUTATIONS.has(input.operation)) {
    throw new UnauthorizedException("Consent ledger is append-only");
  }
  return scopeTenant(input, args, scope.workspaceId);
}

async function scopeWorkspace(
  input: { operation: string; query: (args: QueryArgs) => Promise<unknown>; read: ScopedRead },
  args: QueryArgs,
  scope: WorkspaceScope | undefined,
): Promise<unknown> {
  if (!scope) throw new UnauthorizedException("Workspace required");
  if (scope.kind === "system") return input.query(args);
  const workspaceId = scope.workspaceId;
  const where = args.where ?? {};
  if (input.operation === "create") throw new UnauthorizedException("Workspace required");
  if (LIST_OPS.has(input.operation)) {
    return input.query({ ...args, where: andWhere(where, { id: workspaceId }) });
  }
  if (input.operation === "findUnique" || input.operation === "findUniqueOrThrow") {
    if (typeof where.id === "string" && where.id !== workspaceId) {
      if (input.operation === "findUnique") return null;
      throw new NotFoundException("Not found");
    }
    if (typeof where.slug === "string") {
      const row = await input.read("Workspace", "findFirst", {
        ...args,
        where: { ...where, slug: where.slug, id: workspaceId },
      });
      if (!row && input.operation === "findUniqueOrThrow") throw new NotFoundException("Not found");
      return row;
    }
    return input.query(args);
  }
    if (input.operation === "update" || input.operation === "delete") {
    if (where.id !== workspaceId) throw new NotFoundException("Not found");
    return input.query({ ...args, data: withoutWorkspaceData(args.data) });
  }
  throw new UnauthorizedException("Workspace required");
}

async function scopeTenant(
  input: { model: string; operation: string; query: (args: QueryArgs) => Promise<unknown>; read: ScopedRead },
  args: QueryArgs,
  workspaceId: string,
): Promise<unknown> {
  if (LIST_OPS.has(input.operation)) {
    const next: QueryArgs = { ...args, where: andWhere(args.where, { workspaceId }) };
    if (input.operation === "updateMany" || input.operation === "updateManyAndReturn") {
      next.data = withoutWorkspaceData(args.data);
    }
    return input.query(next);
  }
  if (CREATE_OPS.has(input.operation)) {
    await assertCreateOwner(input, args.data, workspaceId);
    return input.query({ ...args, data: forceWorkspaceId(args.data, workspaceId) });
  }
  if (UNIQUE_OPS.has(input.operation)) return scopeUnique(input, args, workspaceId);
  throw new UnauthorizedException("Workspace required");
}

/**
 * Older models get the signed workspace written over whatever the caller sent. Knowledge rows feed
 * retrieval, so a create naming another workspace is refused instead of silently moved.
 */
const STRICT_CREATE = new Set(["KnowledgeSource", "KnowledgeDocument", "KnowledgeChunk", "BillingCharge", "UsageNotice", "MailLog"]);

/** Child rows whose parent carries its own `workspaceId`. A create must not hang a row off another workspace's parent. */
const PARENT_OF: Record<string, { model: string; key: string; relation: string }> = {
  KnowledgeDocument: { model: "KnowledgeSource", key: "sourceId", relation: "source" },
  KnowledgeChunk: { model: "KnowledgeDocument", key: "documentId", relation: "document" },
};

function parentId(row: Record<string, unknown>, parent: { key: string; relation: string }): unknown {
  if (row[parent.key] !== undefined) return row[parent.key];
  const relation = recordOf(row[parent.relation]);
  if (!relation) return undefined;
  if (relation.create !== undefined || relation.connectOrCreate !== undefined) return null;
  return recordOf(relation.connect)?.id ?? null;
}

async function assertCreateOwner(
  input: { model: string; read: ScopedRead },
  data: QueryArgs["data"],
  workspaceId: string,
): Promise<void> {
  const rows = (Array.isArray(data) ? data : [data]).map(recordOf).filter((row): row is Record<string, unknown> => Boolean(row));
  if (STRICT_CREATE.has(input.model) && rows.some((row) => typeof row.workspaceId === "string" && row.workspaceId !== workspaceId)) {
    throw new NotFoundException("Not found");
  }
  const parent = PARENT_OF[input.model];
  if (!parent) return;
  const found = rows.map((row) => parentId(row, parent));
  // A nested create or a parent we cannot read is refused rather than trusted.
  if (found.some((id) => id !== undefined && typeof id !== "string")) throw new NotFoundException("Not found");
  const ids = [...new Set(found.filter((id): id is string => typeof id === "string"))];
  for (const id of ids) {
    const owner = await input.read(parent.model, "findFirst", { where: { id, workspaceId }, select: { id: true } });
    if (!owner) throw new NotFoundException("Not found");
  }
}

async function scopeUnique(
  input: { model: string; operation: string; query: (args: QueryArgs) => Promise<unknown>; read: ScopedRead },
  args: QueryArgs,
  workspaceId: string,
): Promise<unknown> {
  const where = args.where ?? {};
  if (uniqueTargetsAnotherWorkspace(where, workspaceId)) {
    if (input.operation === "findUnique") return null;
    throw new NotFoundException("Not found");
  }
  const rewritten = rewriteUniqueWorkspace(where, workspaceId);
  if (rewritten) {
    const next = { ...args, where: rewritten, data: withoutWorkspaceData(args.data) };
    if (input.operation === "upsert") {
      next.create = forceWorkspaceRecord(args.create, workspaceId);
      next.update = args.update ? withoutWorkspaceRecord(args.update) : undefined;
    }
    return input.query(next);
  }
  if (input.operation === "findUnique" || input.operation === "findUniqueOrThrow") {
    const row = await input.read(input.model, "findFirst", {
      ...args,
      where: andWhere(where, { workspaceId }),
    });
    if (!row && input.operation === "findUniqueOrThrow") throw new NotFoundException("Not found");
    return row;
  }
  if (input.operation === "upsert") {
    const existing = await input.read(input.model, "findFirst", {
      where: andWhere(where, { workspaceId }),
      select: { id: true },
    });
    if (!existing) {
      const other = await input.read(input.model, "findFirst", { where, select: { id: true, workspaceId: true } });
      const owner = (other as { workspaceId?: string } | null)?.workspaceId;
      if (other && owner && owner !== workspaceId) throw new NotFoundException("Not found");
    }
    return input.query({
      ...args,
      create: forceWorkspaceRecord(args.create, workspaceId),
      update: args.update ? withoutWorkspaceRecord(args.update) : undefined,
    });
  }
  const existing = await input.read(input.model, "findFirst", {
    where: andWhere(where, { workspaceId }),
    select: { id: true },
  });
  if (!existing) throw new NotFoundException("Not found");
  return input.query({ ...args, data: withoutWorkspaceData(args.data) });
}

async function scopeMessage(
  input: { operation: string; query: (args: QueryArgs) => Promise<unknown>; read: ScopedRead },
  args: QueryArgs,
  workspaceId: string,
): Promise<unknown> {
  const conversation = { conversation: { workspaceId } };
  if (LIST_OPS.has(input.operation)) {
    return input.query({ ...args, where: andWhere(args.where, conversation) });
  }
  if (input.operation === "create") {
    const conversationId = recordOf(args.data)?.conversationId;
    if (typeof conversationId !== "string" || !conversationId) throw new NotFoundException("Not found");
    const owner = await input.read("Conversation", "findFirst", {
      where: { id: conversationId, workspaceId },
      select: { id: true },
    });
    if (!owner) throw new NotFoundException("Not found");
    return input.query(args);
  }
  if (input.operation === "findUnique" || input.operation === "findUniqueOrThrow") {
    const row = await input.read("Message", "findFirst", { ...args, where: andWhere(args.where, conversation) });
    if (!row && input.operation === "findUniqueOrThrow") throw new NotFoundException("Not found");
    return row;
  }
  if (input.operation === "update" || input.operation === "delete") {
    const row = await input.read("Message", "findFirst", {
      where: andWhere(args.where, conversation),
      select: { id: true },
    });
    if (!row) throw new NotFoundException("Not found");
    return input.query(args);
  }
  throw new UnauthorizedException("Workspace required");
}

function andWhere(where: unknown, extra: Record<string, unknown>): Record<string, unknown> {
  if (!where || typeof where !== "object" || Array.isArray(where)) return extra;
  if (Object.keys(where).length === 0) return extra;
  return { AND: [where, extra] };
}

function forceWorkspaceId(
  data: QueryArgs["data"],
  workspaceId: string,
): Record<string, unknown> | Array<Record<string, unknown>> {
  if (Array.isArray(data)) return data.map((row) => forceWorkspaceRecord(row, workspaceId));
  return forceWorkspaceRecord(data, workspaceId);
}

function forceWorkspaceRecord(data: unknown, workspaceId: string): Record<string, unknown> {
  return { ...recordOf(data), workspaceId };
}

function withoutWorkspaceData(data: QueryArgs["data"]): QueryArgs["data"] {
  if (data === undefined) return undefined;
  if (Array.isArray(data)) return data.map((row) => withoutWorkspaceRecord(row));
  return withoutWorkspaceRecord(data);
}

function withoutWorkspaceRecord(data: Record<string, unknown>): Record<string, unknown> {
  if (!("workspaceId" in data)) return data;
  const next = { ...data };
  delete next.workspaceId;
  return next;
}

function recordOf(data: unknown): Record<string, unknown> | undefined {
  if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
  return data as Record<string, unknown>;
}

function uniqueTargetsAnotherWorkspace(where: Record<string, unknown>, workspaceId: string): boolean {
  if (typeof where.workspaceId === "string" && where.workspaceId !== workspaceId) return true;
  for (const [key, value] of Object.entries(where)) {
    if (!key.startsWith("workspaceId_") || !value || typeof value !== "object") continue;
    const nested = (value as { workspaceId?: unknown }).workspaceId;
    if (typeof nested === "string" && nested !== workspaceId) return true;
  }
  return false;
}

function rewriteUniqueWorkspace(where: Record<string, unknown>, workspaceId: string): Record<string, unknown> | null {
  if ("workspaceId" in where) return { ...where, workspaceId };
  let bound = false;
  const next: Record<string, unknown> = { ...where };
  for (const [key, value] of Object.entries(next)) {
    if (!key.startsWith("workspaceId_") || !value || typeof value !== "object") continue;
    next[key] = { ...(value as Record<string, unknown>), workspaceId };
    bound = true;
  }
  return bound ? next : null;
}
