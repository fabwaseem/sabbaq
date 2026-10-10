# Admin panel: a superadmin console for the whole product

*Written 10 Oct 2026 for Waseem. Docs only. You are building it, one PR at a time. Prices stay the approved note of 9 Oct 2026 (Starter AED 790, Growth AED 1,490, Scale AED 2,990), the same figures as [../self-serve/README.md](../self-serve/README.md).*

This folder is the build plan for a new internal console at `admin.getsabbaq.com`. The app that is there today is a demo-request desk plus the four SS-01 screens (workspaces, webhook inbox, guarantee refunds). It is not a place you can run the product from.

The new console is the same Next.js app (`apps/admin`), the same hostname, and the same Cloudflare Access gate. The UI, the identity, and the API namespace are new. Brokerage users never see it. `apps/web` stays the brokerage dashboard.

## What already exists

The product is not a green field. The pieces below are on `main` and this track reuses them.

| Area | Where it lives |
|---|---|
| Admin app | `apps/admin`. Next.js 15 App Router, React 19, port 3010. No Tailwind, no component library. Pages: `/` (demo requests), `/workspaces`, `/webhooks`, `/refunds`. Nav is `apps/admin/src/components/top.tsx`. |
| Access gate | `apps/admin/src/middleware.ts` verifies `cf-access-jwt-assertion` and sets `x-sabbaq-email`. Exempt path is `GET /health`. |
| Server-side API | `apps/admin/src/lib/api.ts`. The browser never receives `ADMIN_API_KEY`. Demo desk uses `DEMO_API_URL` / `DEMO_ADMIN_API_KEY` (falling back to `API_URL` / `ADMIN_API_KEY`). The console uses `PRODUCT_API_URL` / `PRODUCT_ADMIN_API_KEY`. |
| Admin key routes | `AdminApiKeyGuard` in `apps/api/src/admin-demo.controller.ts`. `DeskGuard.isAdminKeyPath` lets `/v1/admin/demo-desk` and `/v1/admin/console/*` through without the desk key. Browser `Origin` and `Sec-Fetch-Site` are rejected. |
| Console routes | `AdminConsoleController` at `/v1/admin/console`: list and create workspaces, owner invite, impersonate, webhook list and retry, guarantee report, refund record. |
| Demo desk | `DemoRequest` and `GET`/`PATCH /v1/admin/demo-desk`. Statuses in `DEMO_STATUSES`: `new`, `contacted`, `booked`, `won`, `lost`. |
| Audit | `AuditEvent` and `AuditLog.record` (`apps/api/src/audit.ts`). Actions today: `workspace.create`, `invite.owner`, `webhook.retry`, `impersonate.start`, `impersonate.exit`, `legal.accept`, `billing.refund`. `safeAuditMeta` drops keys that look like tokens, phones, or message text. |
| Impersonation | `AuthService.mintImpersonation`. `AuthToken` kind `impersonate`, 2 minutes, single use. Client session is 15 minutes via `apps/web/src/app/enter/`. It is read/write today. |
| Tenancy | `withWorkspace` and `withSystemScope` in `apps/api/src/workspace-scope.ts`. Cross-tenant reads are an explicit opt-in. `AuditEvent`, `DemoRequest`, and `WebhookEvent` are not tenant models. |
| Break-glass user | `DeskService.ensureSuperadmin` from `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD`. `User.superadmin` is a flag, not a role. `canPerform` in `packages/core/src/access.ts` is the brokerage role check. |
| Product surfaces you will read | Metrics: `DeskService.metrics`, `outcomeReport` in `packages/core/src/metrics.ts`. Weekly report: `GET /v1/reports/weekly`. Costs: `CostEvent`, `GET /v1/costs`. Billing: `apps/api/src/billing.ts`, `FoundingSpot`, `BillingCharge`. WhatsApp: `WhatsAppConnection`, `WhatsAppTemplate`, `tokenHealth`. Knowledge: `KnowledgeSource` and queue `knowledge-ingest`. Mail: `MailLog`, Resend in `apps/api/src/mailer.ts`. |
| Queues | pg-boss in `apps/api/src/webhook-jobs.ts`: `webhook-ingest-v2`, `scheduler-tick`, `knowledge-ingest`, `viewing-reminder`. The old queue `webhook-ingest` is left in place and not deleted. |
| Site | `apps/site`. Sitemap is `apps/site/src/app/sitemap.ts`. IndexNow is `apps/site/scripts/indexnow.mjs`. There is no CMS. |

There is no `apps/demo` directory in this repo. `docs/product-deploy.md` still describes a demo deployment pinned to the tag `demo-v1`. This track treats that deployment as gone. `DemoRequest` rows are Sabbaq’s own sales leads and stay on the product database. See [12-architecture.md](12-architecture.md) before you delete `DEMO_*` env vars.

## What does not exist yet

All of the following are **NEW**:

- An admin identity separate from `User`. Roles `owner`, `ops`, `support`, `finance`, `readonly`. TOTP. A per-admin session. An API that does not accept a shared key from a browser and, after cutover, does not need that key from the admin server either.
- A dashboard shell: sidebar, command palette, saved table views, charts, dark and light.
- A read-only view-as. Today’s impersonation can change brokerage data.
- Feature flags and kill switches stored in the database.
- Cross-workspace stats that do not load every `Conversation` on each page view.
- Workspace detail beyond the list columns in `listWorkspacesUnscoped`.
- User admin, a support inbox, WABA inventory, AI ops, a Paddle ledger, system health, global settings, or a compliance log.
- PII masking. A support login today would see the same payload as you.

## Who it is for

You, and later a small internal team. Brokerage owners, managers, and agents stay on `app.getsabbaq.com`. Do not add these screens to `apps/web`.

| Role | Stored `AdminUser.role` | Can |
|---|---|---|
| Owner | `owner` | Everything, including delete, kill switches, env viewer, IP allowlist. |
| Ops | `ops` | Run the product day to day. No workspace delete, no price-catalog edits, no IP allowlist, no unmasked env. |
| Support | `support` | Find a lead and a conversation. Phone numbers show the last four digits. No billing writes, no plan changes. |
| Finance | `finance` | Billing, refunds, founding slots, revenue. No message bodies and no phone numbers. |
| Read-only | `readonly` | The same pages as ops, with no buttons that mutate, and phones masked. |

The permission table is in [01-foundations.md](01-foundations.md). Hiding a nav link is not the check. The API is the check.

## End-to-end shape

```mermaid
flowchart TD
  access["Cloudflare Access on admin.getsabbaq.com"] --> app["apps/admin server"]
  app --> session["Admin session cookie sabbaq_admin"]
  session --> api["apps/api /v1/admin/*"]
  api --> guard["AdminSessionGuard and role"]
  guard --> scope["withSystemScope"]
  scope --> db["Product Postgres"]
  guard --> audit["AuditEvent on every mutation"]
  app --> viewas["View-as link to app.getsabbaq.com/enter"]
  viewas --> desk["apps/web read-only session, 15 minutes"]
```

The browser talks only to `admin.getsabbaq.com`. That server attaches the admin session when it calls `app-api.getsabbaq.com`. The brokerage app is opened only for view-as, and that session cannot send, approve, or change settings.

## Phase order

Build in this order. Later phases assume the earlier ones. PR-sized tasks are in [13-implementation-plan.md](13-implementation-plan.md).

| Milestone | What it unlocks | Depends on |
|---|---|---|
| P0 Foundations | A signed-in shell with tables, roles, audit, flags, and read-only view-as | Cloudflare Access already on the hostname. |
| P1 Overview and workspaces | The morning page, and a workspace you can inspect and operate | P0. The rollup job should land before you trust the charts. |
| P2 Users | Search a person, fix a lockout, see an invite | P0. |
| P3 Support | Find a lead across workspaces and see why a reply failed | P0. Masking depends on roles. |
| P4 WhatsApp | Every number, template, and webhook in one place | P0. Reuses `WhatsAppConnection` and `WebhookInbox`. |
| P5 AI | Models, prompts, cost, evals, ingest queue | P0. Reads `CostEvent` and `KnowledgeSource`. |
| P6 Billing | Paddle state, refunds, founding slots, reconciliation | P0. The guarantee page already exists and moves here. |
| P7 Sales, site, mail | Demo desk in the new shell, IndexNow, announcements | P0. Demo desk API already exists. |
| P8 System, settings, security, cutover | Health, global defaults, compliance, and the old pages removed | The screens you still use on the old nav. |

P2 through P7 do not block each other once P0 is in. Do not start them by copying `ADMIN_API_KEY` into a client component. P8 cutover is last.

## Definition of done: the console can run a week

An operator who is not you can do all of this without SQL and without the break-glass `User.superadmin` password:

1. Sign in at `admin.getsabbaq.com` through Cloudflare Access, then with an admin password and a TOTP code.
2. Land on an overview that shows trials, active workspaces, leads today, failed sends, and webhook backlog from the rollup tables, not from a full-table scan.
3. Open a workspace and see plan, billing, usage against `PLAN_LIMITS`, WhatsApp token health, onboarding step, and the last audit rows.
4. Suspend that workspace, and see sends stop because `shadowForced` is set. Resume clears only the flag this action set.
5. Search a lead by phone from a support login and see a masked number. The same search from an owner login shows the full number, and writes a `PiiAccessLog` row.
6. Retry one dead webhook and see `AuditEvent` `webhook.retry`.
7. Record a guarantee adjustment the way `/refunds` does today.
8. Flip the kill switch that pauses all sends, send a simulator message, and see it stay a draft. Turn the switch off and see drafts flow again.
9. The browser network panel shows no `ADMIN_API_KEY`, no `DEMO_ADMIN_API_KEY`, and no `PRODUCT_ADMIN_API_KEY`.

View-as is read-only in this track. A write impersonation session is not part of the definition of done.

## Docs in this folder

| Doc | Read it for |
|---|---|
| [01-foundations.md](01-foundations.md) | Shell, tables, auth, roles, audit, flags, view-as |
| [02-overview.md](02-overview.md) | The morning dashboard and the rollup tables |
| [03-workspaces.md](03-workspaces.md) | Workspace list, detail, and operator actions |
| [04-users.md](04-users.md) | Logins, memberships, invites, lockouts |
| [05-leads-and-conversations.md](05-leads-and-conversations.md) | Support search and the conversation viewer |
| [06-whatsapp-meta.md](06-whatsapp-meta.md) | Numbers, templates, webhook inbox |
| [07-ai-ops.md](07-ai-ops.md) | Models, prompts, cost, evals, ingest |
| [08-billing.md](08-billing.md) | Paddle, refunds, founding, reconciliation |
| [09-sales-and-site.md](09-sales-and-site.md) | Demo desk, pipeline, IndexNow |
| [10-system-and-comms.md](10-system-and-comms.md) | Health, queues, mail, banners |
| [11-settings-and-security.md](11-settings-and-security.md) | Global defaults, export/delete, allowlist |
| [12-architecture.md](12-architecture.md) | API namespace, migration, performance, tests, env, hosting |
| [13-implementation-plan.md](13-implementation-plan.md) | AP-01 through AP-54, sizes, risks |

## Rules for the build

- One task in the plan is one PR. Do not bundle a schema change with an unrelated screen.
- Additive migrations. New tables and nullable columns. Do not drop `User.superadmin` or `ADMIN_API_KEY` in the same PR that adds `AdminUser`.
- Cross-tenant queries go through `withSystemScope` and nowhere else. Do not add admin models to `TENANT_MODELS`.
- Every mutation writes `AuditEvent` before the handler returns success. If the audit insert throws, the mutation does not stick. `AuditLog.record` already throws; keep that.
- `safeAuditMeta` stays. Phones, message bodies, tokens, and invite links go in their own tables or not at all.
- The admin UI is English. Do not add `sb-locale` or an Arabic admin bundle. The brokerage dashboard stays EN/AR.
- Authorisation stays on the API. The admin server is a client of that API, the same way `apps/admin/src/lib/api.ts` is today.
- Product mode is the only mode these routes serve. Do not re-open demo-mode header trust on `/v1/admin/*`.
- Prices shown anywhere in this UI come from `PLAN_PRICES` in `packages/core/src/plan-limits.ts` and the Paddle price ids in `paddleConfig()`. Do not type a second price table into a React file.
