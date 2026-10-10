# 01. Foundations

The new console lives in `apps/admin`. Keep the package, the Dockerfile, the Coolify root directory, and the Access middleware. Replace the page chrome. Add an identity that is not `User.superadmin` and not a shared API key.

`apps/admin` is outside the pnpm workspace, same as `apps/site`. It has its own lockfile. Leave it outside the workspace. CI already installs it with `pnpm install --ignore-workspace` (see `docs/admin-deploy.md`).

## Shell

Today `apps/admin/src/app/layout.tsx` loads fonts from `apps/admin/src/fonts.ts` and each page renders `Top`. There is no sidebar, no theme switch, and no command palette. Styles are a single global CSS file, not Tailwind.

**NEW** route group `apps/admin/src/app/(console)/` with a dashboard layout:

| Piece | Choice | Notes |
|---|---|---|
| CSS | Tailwind, shadcn/ui | Init inside `apps/admin` only. Do not import `apps/web` components. |
| Theme | `next-themes`, class strategy | Dark and light. Persist in a cookie `sb-admin-theme`. Default dark. |
| Language | English only | No `copy()` and no `dir` switch. Phone numbers and AED amounts stay `dir="ltr"`. |
| Brand | Existing `Seal` | `apps/admin/src/components/seal.tsx`. Wordmark stays “Sabbaq” plus the Arabic bidi span already in `Top`. |
| Sidebar | Grouped nav | Overview, Workspaces, Users, Support, WhatsApp, AI, Billing, Sales, System, Settings. Items the role cannot read are omitted. |
| Top bar | Email, role, theme, sign out | The Access email and the `AdminUser` email must match. If they do not, the layout renders a refusal, not the sidebar. |
| Command palette | `cmdk` | Cmd-K and Ctrl-K. First version jumps to routes and recent workspaces. Global record search lands with the support search. |
| Density | Tables full width | This is an ops console. Do not copy the marketing site’s layout. |

Old routes (`/`, `/workspaces`, `/webhooks`, `/refunds`) stay until the cutover task. New pages live under the route group so both UIs boot from one process. Do not delete a page you still use to answer a demo request.

## Tables

Every list in this track uses one table component. Do not build a second pager per screen.

**NEW** `apps/admin/src/components/data-table.tsx`, backed by `@tanstack/react-table`. The server owns the query. The client sends:

| Query | Meaning |
|---|---|
| `page` | 1-based. Default 1. |
| `pageSize` | 25, 50, or 100. Default 25. |
| `sort` | One column id. |
| `dir` | `asc` or `desc`. |
| `q` | Free text, max 80 characters, same cap as `ADMIN_LIMITS.queryMax`. |
| `filters` | JSON object of column id to value. Unknown keys are ignored, not an error. |

The API returns `{ rows, page, pageSize, total }`. `Cache-Control: no-store` on every admin response, matching the console controller today.

**NEW** saved views. Model `AdminSavedView`: `id`, `adminUserId`, `resource` (for example `workspaces`), `name`, `query` JSON, `createdAt`. A view is private to that admin. Sharing a view is not in this track.

CSV export hits the same filter and sort, with `pageSize` ignored and a hard cap of 5,000 rows. The response is `text/csv` and an `AuditEvent` `export.csv` with the resource name and the row count, not the rows. Over the cap, the API returns 400 `export_too_large` and tells you to narrow the filter. Do not stream the whole table.

## Charts

**NEW** chart wrappers on shadcn charts (Recharts). The overview is the first consumer. Other screens may use the same sparkline for a token-expiry countdown or a cost bar. No chart fetches its own data. The page loader passes numbers the rollup already computed.

## Auth

Cloudflare Access stays in front. `authenticateAccess` in `apps/admin/src/lib/access.ts` is unchanged. Access proves the Google account. It does not prove an admin role.

### `AdminUser` (**NEW**)

Separate from brokerage `User`. A person can be both; the rows are not linked by foreign key. Matching is the email string, lowercased.

| Column | Notes |
|---|---|
| `id` | `cuid` |
| `email` | Unique, stored lowercased |
| `passwordHash` | bcrypt, cost 10, same as `DeskService.loginUser` |
| `role` | `owner`, `ops`, `support`, `finance`, `readonly` |
| `totpSecretEnc` | AES-256-GCM via the existing v2 encrypt path in `apps/api/src/crypto.service.ts`. Null until enrolment. |
| `totpConfirmedAt` | Null until a code verifies. Login refuses an unconfirmed owner after the grace below. |
| `sessionVersion` | Integer, default 0. Bumped to kill every admin session. |
| `disabledAt` | Set means the account cannot start a session. |
| `lastLoginAt` | |
| `createdAt` | |

Not a tenant model. Do not add it to `TENANT_MODELS`.

Bootstrap: if the table is empty and `ADMIN_BOOTSTRAP_EMAIL` is set, the API inserts one `owner` on startup, but only when that email equals `SUPERADMIN_EMAIL` or you have set both to the same address on purpose. The password is `ADMIN_BOOTSTRAP_PASSWORD`, hashed once, then you rotate it. The process logs the email and never the password. If the table is not empty, the env vars are ignored.

The break-glass brokerage user from `ensureSuperadmin` stays. It can still sign in at `app.getsabbaq.com`. It cannot call `/v1/admin/*`. Do not use it as the day-to-day console login.

### Session

**NEW** cookie `sabbaq_admin` on `admin.getsabbaq.com` only. `httpOnly`, `sameSite: "lax"`, `secure` in production, path `/`, max age 12 hours.

The cookie is an HMAC token, same shape as `awwal_session` (`v1.<body>.<hex>` in `apps/api/src/signed-session.ts`) with a different purpose string, `sabbaq-admin-v1`, so a brokerage cookie does not verify here and this cookie does not verify on the desk. Claims: `adminUserId`, `email`, `role`, `sessionVersion`, `sid`, `exp`.

**NEW** `AdminSession` row: `sid` primary key, `adminUserId`, `expiresAt`, `ip`, `userAgent`, `createdAt`. Logout inserts nothing extra if you delete the row. A disabled user or a bumped `sessionVersion` fails the next request even if the cookie is still inside 12 hours. Reuse the compare in `resolveProductActor`: reload the user and check `sessionVersion` with `secretsEqual` on the version strings.

Idle timeout is 12 hours absolute. There is no sliding refresh in v1. A new login creates a new `sid`.

`POST /v1/admin/session` accepts email, password, and TOTP. It is the one admin route that does not require an existing admin session. It still requires `AdminApiKeyGuard` until cutover, called only from the admin server. Rate limit it like login: 8 failures per email and 30 per IP in 15 minutes, keys prefixed `admin-login:` in `RateLimitCounter`, using `LoginRateLimiter` rather than a second algorithm.

After cutover the admin server proves itself with a short-lived proof instead of `ADMIN_API_KEY`. That proof is specified in [12-architecture.md](12-architecture.md). The browser still never sees either secret.

### TOTP

Enrolment shows a secret and an otpauth URL once. The secret is encrypted before insert. Confirmation is one valid code, then `totpConfirmedAt` is set. Recovery codes: 8 codes, stored as SHA-256 hashes only, single use. Model `AdminRecoveryCode`: `id`, `adminUserId`, `codeHash` unique, `usedAt`.

Owners must have `totpConfirmedAt` set before any other owner can be created. The bootstrap owner gets a 7-day grace from `createdAt` so you are not locked out on the first deploy. After grace, `POST /v1/admin/session` returns 403 `totp_required` until enrolment is done. Other roles cannot sign in until their TOTP is confirmed. There is no grace for them.

Use a maintained TOTP library (30-second step, 6 digits, SHA-1, window of 1 step). Do not write the HOTP loop by hand.

### Roles

**NEW** `adminCan` in `packages/core/src/admin-access.ts`. Actions are strings, not the brokerage `DeskAction` set. Do not fold these into `canPerform`. A brokerage owner must not gain `workspace.delete` because the function was shared.

| Action | owner | ops | support | finance | readonly |
|---|---|---|---|---|---|
| `overview.read` | yes | yes | yes | yes | yes |
| `workspace.read` | yes | yes | yes | yes | yes |
| `workspace.write` | yes | yes | | | |
| `workspace.delete` | yes | | | | |
| `user.read` | yes | yes | yes | | yes |
| `user.write` | yes | yes | | | |
| `support.read` | yes | yes | yes | | yes |
| `support.unmask` | yes | yes | | | |
| `support.write` | yes | yes | yes | | |
| `whatsapp.read` | yes | yes | yes | | yes |
| `whatsapp.write` | yes | yes | | | |
| `ai.read` | yes | yes | | | yes |
| `ai.write` | yes | yes | | | |
| `billing.read` | yes | yes | | yes | yes |
| `billing.write` | yes | | | yes | |
| `sales.read` | yes | yes | yes | | yes |
| `sales.write` | yes | yes | | | |
| `system.read` | yes | yes | | | yes |
| `system.write` | yes | | | | |
| `settings.write` | yes | | | | |
| `flags.write` | yes | yes | | | |
| `kill.write` | yes | | | | |
| `audit.read` | yes | yes | | yes | yes |
| `impersonate` | yes | yes | | | |
| `export.csv` | yes | yes | | yes | |

`flags.write` cannot flip a kill switch. Kill switches use `kill.write`. Finance `export.csv` is billing resources only. The handler checks the resource, not only the action.

A `readonly` session that sends a mutation receives 403 `readonly`. The UI also renders the buttons disabled. Both checks ship in the same task as the guard.

## Audit

`AuditEvent` stays append-only. No update or delete route. Extend `AUDIT_ACTIONS` in `apps/api/src/audit.ts` as each task adds an action. The Postgres column stays a string.

Every admin mutation calls `AuditLog.record` inside the same database transaction as the write when the write is a single Prisma call. Where the write fans out (a suspend that updates a workspace and enqueues nothing), record the audit row first and abort if it fails.

The viewer is `GET /v1/admin/audit` with the shared table query. Columns: time, actor, action, workspace id, target id, ip. `meta` is shown as JSON. The list never joins message bodies.

`actorEmail` is the `AdminUser` email. Keep storing the Access email only as a fallback when the session does not exist yet (the login itself). Login success and failure are `admin.login` and `admin.login_failed`. Failures store the attempted email and the ip, not the password. `safeAuditMeta` already strips a key named `password`.

## Feature flags and kill switches

**NEW** `FeatureFlag`:

| Column | Notes |
|---|---|
| `key` | Unique, dot-separated, for example `ui.command_palette` |
| `enabled` | Boolean |
| `scope` | `global` or `workspace` |
| `workspaceId` | Null when global. No FK, so a deleted workspace leaves the row for the audit trail. |
| `updatedBy` | Email |
| `updatedAt` | |

A workspace row overrides a global row with the same key. Missing key means off.

Kill switches are flags with reserved keys. Only `kill.write` can change them. The send path and the LLM path read them on each use, not from a process cache that survives a flip.

| Key | Effect |
|---|---|
| `kill.sends` | `DeskService.deliver` returns `not_sent` and does not call Meta. Drafts are still stored. |
| `kill.llm` | `LlmService` resolves the provider to `off` after the existing provider pick in `apps/api/src/llm.ts`. FAQ match and templates still run. |
| `kill.checkout` | `POST /v1/billing/checkout` returns 503 even when `BILLING_CHECKOUT_ENABLED=true`. The flag cannot turn checkout on if the env is false. |

The overview shows the three switches as red when on. Flipping one writes `AuditEvent` `flag.set` with `meta.key` and `meta.enabled`.

Other flags (a half-built screen, a per-workspace beta) use the same table. Do not invent a second store.

## View-as

Today “Open” on the workspace list calls `POST /v1/admin/console/impersonate`, which calls `AuthService.mintImpersonation`. The client session is a full superadmin session for 15 minutes. The self-serve note in `docs/self-serve/01-admin-vs-app-separation.md` says that write access is on purpose for concierge setup. This track reverses that for the new button.

**NEW** claim `viewOnly: true` on the impersonation session, next to the existing `impersonating: true` in `packages/core/src/session-claims.ts` and `apps/api/src/signed-session.ts`.

`authorizeProductRequest` rejects any method other than `GET` and `HEAD` when `viewOnly` is set, except `POST /v1/auth/impersonate/exit`. The desk shell banner changes from “Viewing as superadmin” to “Viewing {brand}. Read only. Exit.” Approve, reply, settings save, and shadow toggle return 403 `view_only` and the buttons are not rendered.

The code is still `AuthToken` kind `impersonate`, 2 minutes, single use. Audit action stays `impersonate.start`. Add `meta.viewOnly: true`. Do not add a second token kind.

There is no write-capable open button in this track. Concierge edits happen on the admin workspace screens, which are audited one action at a time.

## Checklist

- [ ] `(console)` layout renders sidebar, theme toggle, and the signed-in email.
- [ ] A list page pages, sorts, and filters on the server.
- [ ] A saved view reloads the same query for that admin only.
- [ ] CSV over 5,000 rows is refused and a smaller export writes `export.csv`.
- [ ] Bootstrap creates one owner and logs no password.
- [ ] A wrong TOTP does not create `AdminSession`.
- [ ] A brokerage `awwal_session` cookie is rejected on `/v1/admin/*`.
- [ ] `readonly` receives 403 on a mutation the UI hid.
- [ ] `kill.sends` stops `deliver` from calling Meta.
- [ ] View-as cannot `POST /v1/conversations/:id/approve`.
- [ ] `AuditEvent` has no update route.

## [WASEEM-ACTION]

- Confirm the Access application on `admin.getsabbaq.com` still allows only the Google accounts you intend. New operators are an `AdminUser` row plus an Access allow. Either one alone is not enough.
- Set `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` on the product API for the first boot, then change the password and turn on TOTP inside the grace window.
- Install an authenticator app before the grace ends. Recovery codes are shown once.
