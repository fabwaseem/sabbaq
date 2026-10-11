import "reflect-metadata";
import { HttpException, RequestMethod, UnauthorizedException } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { afterEach, describe, expect, it } from "vitest";
import { from, lastValueFrom } from "rxjs";
import { mergeAll } from "rxjs/operators";
import { AdminSystemScopeInterceptor } from "../src/modules/admin/admin-system-scope.interceptor";
import { AdminAiController } from "../src/modules/admin/ai.controller";
import { AdminAuditController } from "../src/modules/admin/admin-audit.controller";
import { AdminFlagsController } from "../src/modules/admin/admin-flags.controller";
import { AdminImpersonateController } from "../src/modules/admin/admin-impersonate.controller";
import { AdminMeController } from "../src/modules/admin/admin-me.controller";
import { AdminOverviewController } from "../src/modules/admin/admin-overview.controller";
import { AdminRollupController } from "../src/modules/admin/admin-rollup.controller";
import { AdminSavedViewsController } from "../src/modules/admin/admin-saved-views.controller";
import { AdminSessionController } from "../src/modules/admin/admin-session.controller";
import { AdminTotpController } from "../src/modules/admin/admin-totp.controller";
import { AdminAnnounceController } from "../src/modules/admin/announce.controller";
import { AdminBillingController } from "../src/modules/admin/billing-admin.controller";
import { AdminInvitesController } from "../src/modules/admin/invites.controller";
import { AdminMailController } from "../src/modules/admin/mail-admin.controller";
import { AdminReportsController } from "../src/modules/admin/reports-admin.controller";
import { AdminFollowUpsController, AdminSalesController } from "../src/modules/admin/sales.controller";
import { AdminSecurityController } from "../src/modules/admin/security.controller";
import { AdminSettingsController } from "../src/modules/admin/settings.controller";
import { AdminSiteController } from "../src/modules/admin/site.controller";
import { AdminSupportController } from "../src/modules/admin/support.controller";
import { AdminSystemController } from "../src/modules/admin/system.controller";
import { AdminMembershipsController, AdminUsersController } from "../src/modules/admin/users.controller";
import { AdminWebhooksController } from "../src/modules/admin/webhooks.controller";
import { AdminWhatsappController } from "../src/modules/admin/whatsapp-admin.controller";
import { AdminWorkspacesController } from "../src/modules/admin/admin-workspaces.controller";
import { isAdminKeyPath } from "../src/modules/desk/desk.guard";
import { runScopedOperation, type QueryArgs } from "../src/modules/workspace/workspace-scope";
import { WorkspaceScopeInterceptor } from "../src/modules/workspace/workspace-scope.interceptor";

const previousMode = process.env.PRODUCT_MODE;
const previousScheduler = process.env.SCHEDULER_ENABLED;

afterEach(() => {
  restore("PRODUCT_MODE", previousMode);
  restore("SCHEDULER_ENABLED", previousScheduler);
});

const ADMIN_CONTROLLERS = [
  AdminWorkspacesController,
  AdminUsersController,
  AdminMembershipsController,
  AdminInvitesController,
  AdminSupportController,
  AdminWhatsappController,
  AdminWebhooksController,
  AdminAiController,
  AdminBillingController,
  AdminSalesController,
  AdminFollowUpsController,
  AdminSiteController,
  AdminMailController,
  AdminAnnounceController,
  AdminSystemController,
  AdminSettingsController,
  AdminReportsController,
  AdminSecurityController,
  AdminAuditController,
  AdminFlagsController,
  AdminImpersonateController,
  AdminOverviewController,
  AdminRollupController,
  AdminMeController,
  AdminSavedViewsController,
  AdminSessionController,
  AdminTotpController,
];

describe("admin controllers in product mode", () => {
  it("rejects an unscoped admin read the way production does", async () => {
    productionMode();
    const users = new AdminUsersController(scopedPrisma(), audit, auth);
    await expect(users.list()).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("serves every admin GET inside system scope", async () => {
    productionMode();
    const controllers = buildControllers();
    const reflected = ADMIN_CONTROLLERS.flatMap((controller) => getRoutes(controller)).sort();
    expect(reflected).toEqual(ENDPOINTS.map((endpoint) => endpoint.template).sort());

    const failures: string[] = [];
    const served: string[] = [];
    for (const endpoint of ENDPOINTS) {
      expect(isAdminKeyPath(endpoint.path), endpoint.path).toBe(true);
      const result = await hit(endpoint.path, () => endpoint.call(controllers));
      served.push(endpoint.path);
      if (result.status === 401 || result.status >= 500) {
        failures.push(`${endpoint.path} ${result.status} ${result.message}`);
      }
    }
    expect(failures).toEqual([]);
    expect(served).toEqual(ENDPOINTS.map((endpoint) => endpoint.path));
  });

  it("does not put brokerage reads in system scope", async () => {
    productionMode();
    let where: QueryArgs["where"];
    const run = async () => {
      await Promise.resolve();
      await runScopedOperation({
        model: "Conversation",
        operation: "findMany",
        args: {},
        query: async (args) => {
          where = args.where;
          return [];
        },
        read: async () => null,
      });
      return { ok: true };
    };
    const context = httpContext("GET", "/v1/conversations", "alpha");
    const admin = new AdminSystemScopeInterceptor();
    const workspace = new WorkspaceScopeInterceptor();
    const inner = { handle: () => from(Promise.resolve().then(() => run())) };
    const result = workspace.intercept(context, {
      handle: () => {
        const next = admin.intercept(context, inner);
        if (next instanceof Promise) throw new Error("brokerage path entered system scope");
        return next;
      },
    });
    await lastValueFrom(result);
    expect(where).toEqual({ workspaceId: "alpha" });
  });

  it("keeps system scope for the whole admin handler when the workspace interceptor runs first", async () => {
    productionMode();
    const context = httpContext("GET", "/v1/admin/users/index");
    const admin = new AdminSystemScopeInterceptor();
    const workspace = new WorkspaceScopeInterceptor();
    const inner = {
      handle: () =>
        from(
          Promise.resolve().then(async () => {
            await Promise.resolve();
            return runScopedOperation({
              model: "User",
              operation: "findMany",
              args: {},
              query: async () => [{ id: "user-1" }],
              read: async () => null,
            });
          }),
        ),
    };
    const result = workspace.intercept(context, {
      handle: () => from(Promise.resolve(admin.intercept(context, inner))).pipe(mergeAll()),
    });
    await expect(lastValueFrom(result)).resolves.toEqual([{ id: "user-1" }]);
  });
});

const ENDPOINTS: Array<{ template: string; path: string; call: (controllers: Controllers) => Promise<unknown> | unknown }> = [
  { template: "/v1/admin/workspaces/index", path: "/v1/admin/workspaces/index", call: (c) => c.workspaces.list() },
  { template: "/v1/admin/workspaces/:id", path: "/v1/admin/workspaces/ws-1", call: (c) => c.workspaces.detail(actor(), "ws-1") },
  { template: "/v1/admin/users/index", path: "/v1/admin/users/index", call: (c) => c.users.list() },
  { template: "/v1/admin/users/:id", path: "/v1/admin/users/user-1", call: (c) => c.users.detail("user-1") },
  { template: "/v1/admin/users/:id/logins", path: "/v1/admin/users/user-1/logins", call: (c) => c.users.logins("user-1") },
  { template: "/v1/admin/users/:id/limits", path: "/v1/admin/users/user-1/limits", call: (c) => c.users.limits("user-1") },
  { template: "/v1/admin/invites/index", path: "/v1/admin/invites/index", call: (c) => c.invites.list() },
  { template: "/v1/admin/support/conversations", path: "/v1/admin/support/conversations", call: (c) => c.support.conversations(actor()) },
  {
    template: "/v1/admin/support/conversations/:id",
    path: "/v1/admin/support/conversations/conv-1",
    call: (c) => c.support.conversation(actor(), "conv-1", "ticket"),
  },
  { template: "/v1/admin/whatsapp/numbers", path: "/v1/admin/whatsapp/numbers", call: (c) => c.whatsapp.numbers(actor()) },
  { template: "/v1/admin/whatsapp/templates", path: "/v1/admin/whatsapp/templates", call: (c) => c.whatsapp.templates(actor()) },
  { template: "/v1/admin/webhooks", path: "/v1/admin/webhooks", call: (c) => c.webhooks.list() },
  { template: "/v1/admin/webhooks/:id/payload", path: "/v1/admin/webhooks/hook-1/payload", call: (c) => c.webhooks.payload(actor(), "hook-1") },
  { template: "/v1/admin/ai", path: "/v1/admin/ai", call: (c) => c.ai.show() },
  { template: "/v1/admin/ai/prompts", path: "/v1/admin/ai/prompts", call: (c) => c.ai.prompts() },
  { template: "/v1/admin/ai/evals", path: "/v1/admin/ai/evals", call: (c) => c.ai.evals() },
  { template: "/v1/admin/ai/costs", path: "/v1/admin/ai/costs", call: (c) => c.ai.costs("2026-10") },
  { template: "/v1/admin/ai/ingest", path: "/v1/admin/ai/ingest", call: (c) => c.ai.ingest() },
  { template: "/v1/admin/billing/workspaces", path: "/v1/admin/billing/workspaces", call: (c) => c.billing.workspaces() },
  { template: "/v1/admin/billing/transactions", path: "/v1/admin/billing/transactions", call: (c) => c.billing.transactions() },
  { template: "/v1/admin/billing/guarantee", path: "/v1/admin/billing/guarantee", call: (c) => c.billing.guarantee("ws-1", "2026-10") },
  { template: "/v1/admin/billing/refunds", path: "/v1/admin/billing/refunds", call: (c) => c.billing.refunds() },
  { template: "/v1/admin/billing/dunning", path: "/v1/admin/billing/dunning", call: (c) => c.billing.dunning() },
  { template: "/v1/admin/billing/founding", path: "/v1/admin/billing/founding", call: (c) => c.billing.founding() },
  { template: "/v1/admin/billing/catalog", path: "/v1/admin/billing/catalog", call: (c) => c.billing.catalog(actor()) },
  { template: "/v1/admin/demo-requests/index", path: "/v1/admin/demo-requests/index", call: (c) => c.sales.list(actor()) },
  { template: "/v1/admin/sales/follow-ups", path: "/v1/admin/sales/follow-ups", call: (c) => c.followUps.followUps() },
  { template: "/v1/admin/site/sitemap", path: "/v1/admin/site/sitemap", call: (c) => c.site.sitemap() },
  { template: "/v1/admin/mail", path: "/v1/admin/mail", call: (c) => c.mail.list() },
  { template: "/v1/admin/mail/preview", path: "/v1/admin/mail/preview", call: (c) => c.mail.preview("welcome", "en") },
  { template: "/v1/admin/reports/cohort", path: "/v1/admin/reports/cohort", call: (c) => c.reports.cohort() },
  { template: "/v1/admin/reports/funnel", path: "/v1/admin/reports/funnel", call: (c) => c.reports.funnel() },
  { template: "/v1/admin/reports/channels", path: "/v1/admin/reports/channels", call: (c) => c.reports.channels() },
  { template: "/v1/admin/reports/leak", path: "/v1/admin/reports/leak", call: (c) => c.reports.leak() },
  { template: "/v1/admin/reports/weekly", path: "/v1/admin/reports/weekly", call: (c) => c.reports.weekly("ws-1") },
  { template: "/v1/admin/reports/agents", path: "/v1/admin/reports/agents", call: (c) => c.reports.agents("ws-1") },
  { template: "/v1/admin/security/sessions", path: "/v1/admin/security/sessions", call: (c) => c.security.sessions() },
  { template: "/v1/admin/security/requests", path: "/v1/admin/security/requests", call: (c) => c.security.requests() },
  { template: "/v1/admin/security/dpa", path: "/v1/admin/security/dpa", call: (c) => c.security.dpa() },
  { template: "/v1/admin/security/pii", path: "/v1/admin/security/pii", call: (c) => c.security.pii() },
  { template: "/v1/admin/settings", path: "/v1/admin/settings", call: (c) => c.settings.list() },
  { template: "/v1/admin/system/health", path: "/v1/admin/system/health", call: (c) => c.system.health() },
  { template: "/v1/admin/system/version", path: "/v1/admin/system/version", call: (c) => c.system.version() },
  { template: "/v1/admin/system/env", path: "/v1/admin/system/env", call: (c) => c.system.env(actor()) },
  { template: "/v1/admin/system/queues", path: "/v1/admin/system/queues", call: (c) => c.system.queues() },
  { template: "/v1/admin/system/limits", path: "/v1/admin/system/limits", call: (c) => c.system.limits(actor()) },
  { template: "/v1/admin/audit", path: "/v1/admin/audit", call: (c) => c.audit.list() },
  { template: "/v1/admin/flags", path: "/v1/admin/flags", call: (c) => c.flags.list() },
  { template: "/v1/admin/overview", path: "/v1/admin/overview", call: (c) => c.overview.overview(actor()) },
  { template: "/v1/admin/me", path: "/v1/admin/me", call: (c) => c.me.me(actor()) },
  { template: "/v1/admin/saved-views", path: "/v1/admin/saved-views", call: (c) => c.savedViews.list(actor()) },
];

type Controllers = ReturnType<typeof buildControllers>;

function productionMode(): void {
  process.env.PRODUCT_MODE = "1";
  delete process.env.SCHEDULER_ENABLED;
}

function buildControllers() {
  const prisma = scopedPrisma();
  const desk = {
    listWorkspaces: async () => [],
    weeklyReport: async () => ({}),
    conversationUsage: async () => ({ month: "2026-10", usage: 0, cap: 100, overageBlocks: 0 }),
    agentReplyReport: async () => ({}),
    guarantee: {
      guaranteeReport: async () => ({}),
      guaranteeRefunds: async () => [],
    },
  };
  return {
    workspaces: new AdminWorkspacesController(desk as never, audit, auth, prisma),
    users: new AdminUsersController(prisma, audit, auth),
    invites: new AdminInvitesController(prisma, audit),
    support: new AdminSupportController(prisma, audit),
    whatsapp: new AdminWhatsappController(prisma, desk as never, audit),
    webhooks: new AdminWebhooksController(prisma, {} as never, {} as never, audit),
    ai: new AdminAiController(prisma, audit),
    billing: new AdminBillingController(prisma, audit, desk as never),
    sales: new AdminSalesController(prisma, audit),
    followUps: new AdminFollowUpsController(prisma, audit),
    site: new AdminSiteController(audit),
    mail: new AdminMailController(prisma),
    reports: new AdminReportsController(prisma, desk as never, audit),
    security: new AdminSecurityController(prisma, audit),
    settings: new AdminSettingsController(prisma, audit),
    system: new AdminSystemController(prisma, audit),
    audit: new AdminAuditController(prisma),
    flags: new AdminFlagsController(prisma, audit),
    overview: new AdminOverviewController(prisma),
    me: new AdminMeController(),
    savedViews: new AdminSavedViewsController(prisma),
  };
}

const audit = { record: async () => undefined } as never;
const auth = {} as never;

function actor(): { adminActor: { adminUserId: string; email: string; role: string; nav: string[]; sid: string }; query: Record<string, string>; header: () => undefined; headers: Record<string, string> } {
  return {
    adminActor: { adminUserId: "admin-1", email: "owner@getsabbaq.com", role: "owner", nav: [], sid: "sid-1" },
    query: {},
    header: () => undefined,
    headers: {},
  };
}

async function hit(path: string, run: () => Promise<unknown> | unknown): Promise<{ status: number; message: string }> {
  const interceptor = new AdminSystemScopeInterceptor();
  const context = httpContext("GET", path);
  const next = { handle: () => from(Promise.resolve().then(async () => await run())) };
  try {
    const result = interceptor.intercept(context, next);
    const observable = result instanceof Promise ? await result : result;
    await lastValueFrom(observable);
    return { status: 200, message: "" };
  } catch (error) {
    return { status: statusOf(error), message: error instanceof Error ? error.message : String(error) };
  }
}

function statusOf(error: unknown): number {
  if (error instanceof HttpException) return error.getStatus();
  return 500;
}

function httpContext(method: string, path: string, workspaceId?: string) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        method,
        path,
        url: path,
        header: (name: string) => (workspaceId && name.toLowerCase() === "x-workspace-id" ? workspaceId : undefined),
        headers: workspaceId ? { "x-workspace-id": workspaceId } : {},
      }),
    }),
  } as never;
}

function getRoutes(controller: new (...args: never[]) => object): string[] {
  const prefix = String(Reflect.getMetadata(PATH_METADATA, controller) ?? "").replace(/^\/+|\/+$/g, "");
  const paths: string[] = [];
  for (const name of Object.getOwnPropertyNames(controller.prototype)) {
    const fn = (controller.prototype as Record<string, unknown>)[name];
    if (typeof fn !== "function" || name === "constructor") continue;
    if (Reflect.getMetadata(METHOD_METADATA, fn) !== RequestMethod.GET) continue;
    const raw = Reflect.getMetadata(PATH_METADATA, fn);
    const suffix = raw === undefined || raw === "/" || raw === "" ? "" : String(raw).replace(/^\/+/, "");
    paths.push(`/v1/${[prefix, suffix].filter(Boolean).join("/")}`);
  }
  return paths;
}

const DELEGATE_MODEL: Record<string, string> = {
  workspace: "Workspace",
  user: "User",
  authToken: "AuthToken",
  conversation: "Conversation",
  message: "Message",
  whatsAppConnection: "WhatsAppConnection",
  whatsAppTemplate: "WhatsAppTemplate",
  agent: "Agent",
  listing: "Listing",
  costEvent: "CostEvent",
  knowledgeSource: "KnowledgeSource",
  knowledgeDocument: "KnowledgeDocument",
  knowledgeChunk: "KnowledgeChunk",
  billingCharge: "BillingCharge",
  usageNotice: "UsageNotice",
  mailLog: "MailLog",
  consentEvent: "ConsentEvent",
  inboundEmail: "InboundEmail",
  onboardingState: "OnboardingState",
  analyticsEvent: "AnalyticsEvent",
  demoRequest: "DemoRequest",
  webhookEvent: "WebhookEvent",
  settings: "Settings",
};

function scopedPrisma() {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "then" || typeof prop !== "string") return undefined;
        if (prop === "$queryRaw" || prop === "$queryRawUnsafe" || prop === "$executeRaw") return async () => 1;
        return modelDelegate(DELEGATE_MODEL[prop] ?? prop.slice(0, 1).toUpperCase() + prop.slice(1));
      },
    },
  ) as never;
}

function modelDelegate(model: string) {
  return new Proxy(
    {},
    {
      get(_target, op) {
        if (op === "then" || typeof op !== "string") return undefined;
        return (args?: QueryArgs) =>
          runScopedOperation({
            model,
            operation: op,
            args: args ?? {},
            query: async () => fixture(model, op),
            read: async () => null,
          });
      },
    },
  );
}

function fixture(model: string, operation: string): unknown {
  if (operation === "count") return 0;
  if (operation === "aggregate") return { _sum: { usd: null } };
  if (operation === "groupBy" || operation === "findMany") return [];
  if (operation === "findUnique" || operation === "findFirst") {
    if (model === "Workspace") return workspaceRow();
    if (model === "User") return userRow();
    if (model === "Conversation") return conversationRow();
    if (model === "WebhookEvent") return { id: "hook-1", payload: {}, provider: "whatsapp" };
    return null;
  }
  return { id: "row" };
}

function workspaceRow() {
  return {
    id: "ws-1",
    slug: "marina",
    name: "Marina",
    brandName: "Marina",
    timezone: "Asia/Dubai",
    plan: "starter",
    billingStatus: "active",
    tone: null,
    doNotSay: [],
    shadowMode: false,
    shadowForced: false,
    simulatorEnabled: false,
    founding: false,
    listingFeedStatus: null,
    listingFeedError: null,
    onboarding: null,
  };
}

function userRow() {
  return {
    id: "user-1",
    email: "agent@example.com",
    role: "agent",
    disabledAt: null,
    memberships: [],
    superadmin: false,
    sessionVersion: 1,
    emailVerifiedAt: null,
    workspaceId: "ws-1",
  };
}

function conversationRow() {
  return {
    id: "conv-1",
    leadName: "Layla",
    leadPhone: "+971500000000",
    status: "open",
    workspaceId: "ws-1",
    state: {},
    lastInboundAt: null,
  };
}

function restore(name: "PRODUCT_MODE" | "SCHEDULER_ENABLED", value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
