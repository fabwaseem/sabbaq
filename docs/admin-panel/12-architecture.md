# 12. Architecture, migration, and hosting

How the new console sits on the process you already run, how you leave the old pages, and the rules that keep a cross-tenant query from becoming a cross-tenant leak.

## API namespace

New handlers live under `apps/api/src/admin/`. One Nest module, `AdminModule`, imported from `apps/api/src/app.module.ts`. Controllers are split by area (`admin-workspaces.controller.ts`, and so on) so a PR does not keep growing `admin-console.controller.ts`.

Public paths:

| Path | Auth |
|---|---|
| `POST /v1/admin/session` | Admin server proof, then email, password, TOTP. Rate limited. |
| `POST /v1/admin/session/logout` | Admin session. |
| `GET` and `POST /v1/admin/*` | `AdminSessionGuard` plus `adminCan`. |

`DeskGuard.isAdminKeyPath` grows to cover `/v1/admin/` for the session routes so the desk key is not also required. A brokerage session is not accepted. `authorizeProductRequest` returns 401 on these paths even for `User.superadmin`.

The guard loads `AdminUser` by the cookie’s `adminUserId`, checks `sessionVersion`, `disabledAt`, and `AdminSession.sid`. It then runs the handler inside `withSystemScope`. A handler that needs a single workspace’s tenant helper calls `withWorkspace` inside that scope for the duration of the tenant call. It does not trust a workspace id from the cookie. The id comes from the URL, and the handler checks the row exists.

Mutations open a Prisma transaction, write the row, write `AuditEvent`, and commit. A failed audit rolls the change back.

### Server proof, after cutover

Until cutover, the admin server sends `Authorization: Bearer ${ADMIN_API_KEY}` plus the admin session cookie (or a header `x-admin-session` that forwards the cookie value). The key proves the caller is the admin server. The session proves the human.

After cutover, delete the key from the admin server. The session cookie is signed with `SESSION_SECRET` and the purpose `sabbaq-admin-v1`. The API verifies the signature. Cloudflare Access is still in front of the admin origin, so a stolen session also needs a request from that server. Bind the session to a server-only header `x-admin-origin: admin` that the browser cannot set because the browser never calls the API. `assertAdminCaller` already rejects `Origin` and `Sec-Fetch-Site`. Keep that rejection on the new routes forever.

Do not put the session token in local storage. The Next server reads the httpOnly cookie and forwards it. Server actions, same as `apps/admin/src/app/actions.ts` today.

### RBAC

`AdminSessionGuard` reads the required action from a decorator `@AdminPerm('workspace.write')`. Missing decorator on a new route fails the unit test that imports the controller and asserts every method has a permission. That test is part of the guard task and stays red when someone adds a route without one.

`readonly` fails closed: any method other than `GET` and `HEAD` is 403 unless the permission table says otherwise. The table does not say otherwise for `readonly`.

## Tenancy

`withSystemScope` is the only supported way to list across workspaces. Copy the pattern in `listWorkspaces`. Do not set a Postgres session variable and do not bypass the Prisma extension with `$queryRaw` unless the query is one of the rollup aggregates. Raw SQL binds every id as a parameter and lives in one file, `apps/api/src/admin/rollup-sql.ts`, so a review can see it. The knowledge search note in the self-serve plan applies here too: a raw query without a bound workspace is allowed only because the function is system-scoped and tested.

Admin models stay out of `TENANT_MODELS`:

`AdminUser`, `AdminSession`, `AdminRecoveryCode`, `AdminSavedView`, `AdminNote`, `WorkspaceTag`, `AdminCredit`, `FeatureFlag`, `PlatformSetting`, `PlatformDay`, `WorkspaceDay`, `PiiAccessLog`, `LoginEvent`, `PromptVersion`, `EvalRun`, `ReplyFlag`, `BillingTransaction`, `SalesTask`, `Announcement`, `BackupAttestation`, `SchedulerHeartbeat`, `DataRequest`, `RetentionRun`, `ReportSend`.

`Announcement` is read from the brokerage app under the workspace session, but the rows are global. The brokerage route filters by time and locale in code. It does not rely on the tenant extension.

## Performance

The overview and the reports read `PlatformDay` and `WorkspaceDay`. See [02-overview.md](02-overview.md).

Indexes, each in the migration of the task that first queries them:

| Index | Why |
|---|---|
| `Conversation (leadPhone)` | Cross-workspace phone search. |
| `Conversation (updatedAt)` | Default support list. |
| `Conversation (workspaceId, firstInboundAt)` | Rollup and the billing meter. `(workspaceId)` alone already exists. |
| `Message (createdAt)` | Failed-send counts. Status can be a partial index where status is `failed` or `not_sent` if the count gets slow. |
| `CostEvent (workspaceId, createdAt)` | Month sums. `(workspaceId)` exists. |
| `User (createdAt)` | Signup funnel. |
| `DemoRequest` | Already indexed on status, created, WhatsApp. |
| `WebhookEvent (provider, status, receivedAt)` | Billing and inbox filters. |
| `AuditEvent (actorEmail, createdAt)` | The security screen. |
| `WorkspaceDay (workspaceId, day)` | Detail charts. |

The rollup job is the only writer of those day tables. Page loads do not recompute a year. Today’s strip is one bounded query with a 3-second statement timeout.

List endpoints always have `take`. A missing pager is a review block. Default 25, max 100, except CSV which is a separate route with the 5,000 cap.

## Testing

| Layer | Where | What |
|---|---|---|
| Role table | `packages/core/test/admin-access.test.ts` | Every action against every role. A new action fails this file until the row is filled. |
| Guards | `apps/api/test/admin-session.test.ts` | Bad signature, old `sessionVersion`, disabled user, brokerage cookie, missing permission, `readonly` POST. |
| Tenancy | `apps/api/test/admin-scope.test.ts` | A workspace handler under system scope still cannot return another workspace’s messages when the id is wrong. Phone search returns only exact matches. |
| Masking | `apps/api/test/admin-pii.test.ts` | Support payload has no full phone. Owner payload writes `PiiAccessLog`. |
| Audit | Each mutation test | Asserts the action string and that `meta` has no phone or body. |
| Kill switch | `apps/api/test/admin-kill.test.ts` | `kill.sends` makes `deliver` skip Meta. `kill.llm` resolves `off`. `kill.checkout` returns 503. |
| Admin UI | `apps/admin/tests/` | Query-string parsing, CSV cap, the client bundle test: built server files under `apps/admin/.next` are not required in CI. A unit test imports the API helper and asserts the key is read from `process.env` inside a server module. A static check greps `apps/admin/src/app` and `components` for `ADMIN_API_KEY` and fails if a client component references it. |
| Rollup | `apps/api/test/admin-rollup.test.ts` | Fixture conversations, one day, known median. Second run does not duplicate. `isTest` excluded. |

No Playwright in this track. The shell task includes a manual checklist in the PR: sign in, toggle theme, open Cmd-K, page a table. Say that the checklist was done. CI does not pretend to click.

`pnpm --dir apps/admin test` and `pnpm --dir apps/admin typecheck` stay the admin commands. API tests stay `pnpm --filter @sabbaq/api test` for the files you touch.

## Env

Names only. Generate values in the secret store.

### New on the API

| Name | Notes |
|---|---|
| `ADMIN_BOOTSTRAP_EMAIL` | First owner. Ignored once an `AdminUser` exists. |
| `ADMIN_BOOTSTRAP_PASSWORD` | Hashed on insert. Remove from the secret store after you rotate it in the UI. |
| `INDEXNOW_KEY` | Replaces the literal in `apps/site/scripts/indexnow.mjs`. |
| `LOG_TAIL_URL` | Optional link on the system page. |
| `GIT_SHA` / `GIT_REF` | Set by the deploy. Optional. |

`SESSION_SECRET` already signs the brokerage cookie. The admin cookie uses the same secret and a different purpose string. You do not need a second secret. Rotating `SESSION_SECRET` signs everyone out of both apps. That is existing behaviour.

### Stays on the API

`ADMIN_API_KEY` until cutover. `PRODUCT_MODE=1`. Paddle, Meta, OpenAI, Resend, Turnstile, R2, and encryption vars stay as `docs/product-deploy.md` describes them. This track does not change encryption.

### On the admin app, until cutover

| Name | Notes |
|---|---|
| `PRODUCT_API_URL` | Product API origin. Becomes the only API origin. |
| `PRODUCT_ADMIN_API_KEY` | Matches the API’s `ADMIN_API_KEY`. |
| `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD` | Unchanged. |
| `NEXT_PUBLIC_GIT_SHA` | Optional, baked at build. |

### Removed at cutover

| Name | Why it exists today |
|---|---|
| `DEMO_API_URL` | Demo desk origin. Falls back to `API_URL`. |
| `DEMO_ADMIN_API_KEY` | Demo desk key. Falls back to `ADMIN_API_KEY`. |
| `API_URL` on the admin app | The old fallback for the demo desk. |
| `ADMIN_API_KEY` on the admin app | The old fallback. The API keeps its copy until the server proof no longer uses it, then you remove it from the API as well. |
| `PRODUCT_API_URL` | Renamed to `API_URL` meaning the product API only, or kept as `PRODUCT_API_URL` if you would rather not overload the old name. Pick one in the cutover PR and delete the other. |
| `PRODUCT_ADMIN_API_KEY` | Gone with the key. |

`DEMO_PASSWORD` on the API is already ignored when `PRODUCT_MODE=1`. Leave it documented in the product deploy note. Do not add it to the admin app.

There is no demo app in this repo. `docs/product-deploy.md` still tells a reader to keep `demo.getsabbaq.com` on the tag `demo-v1`. Before you delete the env vars, confirm that deployment is stopped and that every `DemoRequest` you still care about is in the product database. If the demo database has rows the product database does not, export them first. That export is a one-off you run, not a feature.

## Hosting

One Coolify service, root `apps/admin`, Dockerfile `apps/admin/Dockerfile`, health check `GET /health`. Hostname `admin.getsabbaq.com`. Cloudflare Access in front, including `/health` on the public hostname. The container health check hits the process directly and stays exempt in middleware.

Do not create `ops.getsabbaq.com` or a second Access application. Do not put the admin app on the same origin as `app.getsabbaq.com`.

The API stays `app-api.getsabbaq.com`. It is not behind Access. The admin routes rely on the session signature and the browser-header rejection. They are not a public product API, but they are reachable on the API host, which is why the signature and the rate limit exist. Do not add CORS for `admin.getsabbaq.com`.

## Migration from the current admin app

Keep:

- The package, the lockfile, the Dockerfile, `middleware.ts`, `lib/access.ts`, `lib/security-headers.ts`, `/health`.
- `Seal` and the wordmark.
- The demo-desk service functions until the new sales page calls them.
- The console service functions for workspaces, invites, webhooks, and refunds until the new pages call the new paths.
- Cloudflare Access.

Replace:

- `Top` as the primary nav, once the sidebar exists. Leave `Top` on the old pages so they still render.
- Hand-rolled tables, one screen at a time, with the shared data table.
- Any path that would send `ADMIN_API_KEY` to the browser. There is no such path today. Do not add one.

Cutover PR, last:

- Redirect `/`, `/workspaces`, `/webhooks`, and `/refunds` to the new routes.
- Delete `components/desk.tsx`, `workspaces.tsx`, `webhook-inbox.tsx`, `guarantee-refunds.tsx` when nothing imports them.
- Switch `lib/api.ts` off `DEMO_*`.
- Remove `AdminApiKeyGuard` from routes that now require a session. Keep the guard on `POST /v1/admin/session` only if you still want a server key. The cutover task removes it there too, once the signed session is the proof.
- Update `docs/admin-deploy.md` in that same PR so the deploy note matches the env that is left.

The old `/v1/admin/console/*` paths return 404 after cutover. Update `isAdminConsolePath` in the same PR so a leftover key cannot keep using them.

## What this track will not do

- A customer-facing status page.
- Editing the marketing site’s copy.
- Write-capable impersonation.
- Charging a card from the console. Paddle stays the merchant of record.
- Rebuilding `apps/web`.
