# 01. Superadmin screens leave the client app

Today a brokerage user and a superadmin share one Next.js app. The Workspaces list, create-workspace form, owner invite, owner password form, and the webhook dead-letter list all render at `app.getsabbaq.com/admin`.

That page is `apps/web/src/app/(desk)/admin/page.tsx`. The nav item is in `apps/web/src/components/shell.tsx`: a `NavLink` to `/admin` labelled “Workspaces”, shown only when `session.superadmin` is true. A superadmin with no workspace is sent there automatically (`router.replace("/admin")` when `noWorkspace` is set).

The admin app (`apps/admin`, hostname `admin.getsabbaq.com`) does not have these screens. It is a demo-request desk behind Cloudflare Access. See `docs/admin-deploy.md` and `apps/admin/src/middleware.ts`.

## What stays where

| Surface | Audience | After this work |
|---|---|---|
| `apps/web` (`app.getsabbaq.com`) | Brokerage owner, manager, and later agent logins | Inbox, settings, onboarding, billing, WhatsApp connect. No superadmin screens and no `/admin` route. |
| `apps/admin` (`admin.getsabbaq.com`) | Waseem, behind Cloudflare Access | Demo requests (already), plus Workspaces, invites, and the webhook inbox. |
| `apps/api` | Both apps | Same authority checks. The browser never becomes the source of truth. |

Do not build a second “hardened” UI inside `apps/web` with a secret path. The client bundle would still ship the screens, and a superadmin cookie on the client origin is a larger blast radius than an Access-gated app.

## What the client app does today

`apps/web/src/app/(desk)/admin/page.tsx` polls and posts:

| UI action | Client call | API |
|---|---|---|
| List workspaces | `GET /api/desk/admin/workspaces` | `GET /v1/admin/workspaces` |
| Create workspace and optional owner email | `POST /api/desk/admin/workspaces` | `POST /v1/admin/workspaces` |
| Create owner with a password | `POST /api/desk/admin/users` | `POST /v1/admin/users` |
| Invite owner | `POST /api/desk/admin/invites` | `POST /v1/admin/invites` |
| List dead letters | `GET /api/desk/admin/superadmin/webhook-events` | `GET /v1/admin/superadmin/webhook-events` |
| Retry one row | `POST .../webhook-events/:id/retry` | `POST /v1/admin/superadmin/webhook-events/:id/retry` |
| Open a workspace | `POST /api/workspace` with `{ workspaceId }` | No API. The Next route rewrites the cookie. |

The desk proxy is `apps/web/src/app/api/desk/[...path]/route.ts`. It forwards the signed session. Product mode then ignores any client-supplied `x-workspace-id` and `x-superadmin` (`authorizeProductRequest` in `apps/api/src/product-auth.ts`).

`permissionFor` maps the workspace and webhook routes to the `workspaces` action. `canPerform` (`packages/core/src/access.ts`) grants `workspaces` only when `actor.superadmin` is true. Owner and manager do not have it. The controller also calls `assertSuperadmin`, which requires the header `x-superadmin === "1"`. In product mode that header is written by the guard from `User.superadmin`, not from the browser.

Keep those checks. Moving the UI does not relax them.

Demo mode is different: `authorizeProductRequest` returns immediately when `productMode()` is false, and the demo still trusts headers. Do not “fix” demo mode in this track. Self-serve runs with `PRODUCT_MODE` on.

## What the admin app does today

- `apps/admin/src/middleware.ts` verifies the Cloudflare Access JWT (`cf-access-jwt-assertion`) and sets `x-sabbaq-email`.
- Pages never call the API from the browser. `apps/admin/src/lib/api.ts` sends `Authorization: Bearer ${ADMIN_API_KEY}` from the server.
- The only API surface is `GET` and `PATCH /v1/admin/demo-desk`, guarded by `AdminApiKeyGuard` (`apps/api/src/admin-demo.controller.ts`). The actor email is `x-admin-actor`.

Copy that pattern for the new screens. The Access JWT proves who is at the keyboard. The API key proves the call came from the admin server. The actor email is stored on every mutation.

## Screens to move

Build these in `apps/admin`. They are server components plus server actions, same as `apps/admin/src/app/page.tsx` and `apps/admin/src/app/actions.ts`.

1. **Workspaces.** Columns already returned by `DeskService.listWorkspaces`: `id`, `slug`, `name`, `brandName`, `connected`, `tokenStatus`, `simulatorEnabled`. Add plan and billing status once those columns exist (**NEW**, see [05-billing-paddle.md](05-billing-paddle.md)).
2. **Create workspace.** Same fields as today’s form: legal name, brand name, slug, optional owner email. The API already creates the row and, in product mode, calls `AuthService.invite` with `role: "owner"`. Keep that for concierge pilots. Self-serve owners do not come through this form.
3. **Invite owner.** `POST /v1/admin/invites`. The raw invite link is returned only when Resend is not configured (`AuthService.sendLink`). The admin UI may show that link. The client app must not.
4. **Webhook inbox.** `WebhookInbox.list` returns unresolved rows (`pending`, `failed`, `dead`). Show `id`, `workspaceId`, `status`, `attempts`, `lastError`, `receivedAt`, `nextAttemptAt`. Retry calls the existing retry method, which sets the row back to `pending` and enqueues it on pg-boss. Do not edit `"pgboss".job` by hand (`docs/product-deploy.md`).
5. **Open workspace.** Replaces the “Open” button. Specified below.

`POST /v1/admin/users` (create an owner by typing their password) should not be copied into the new UI. It puts a password in a form you operate. Keep the route for now so a script can still call it, but the admin screen uses invites only. A later task can delete the route once no script needs it.

## API shape for the admin app

**NEW** routes, all behind `AdminApiKeyGuard`, all requiring `x-admin-actor` (the Access email):

| Method and path | Behaviour |
|---|---|
| `GET /v1/admin/workspaces` | Same payload as today’s superadmin list. |
| `POST /v1/admin/workspaces` | Same body as today. Writes an audit row. |
| `POST /v1/admin/invites` | Same body as today. Writes an audit row. |
| `GET /v1/admin/webhook-events` | Same payload as `GET /v1/admin/superadmin/webhook-events`. |
| `POST /v1/admin/webhook-events/:id/retry` | Same as the current retry. Writes an audit row. |
| `POST /v1/admin/impersonate` | Body `{ workspaceId }`. Returns a one-time code. Writes an audit row. |

The existing `/v1/admin/superadmin/*` and `/v1/admin/workspaces` session routes stay until the client page is gone, then return 404 in product mode. Do not leave two UIs live.

These new routes run inside `withSystemScope`, the same way `listWorkspaces` does. They are not tenant-scoped queries.

## Open workspace, with an audit trail

Today `apps/web/src/app/api/workspace/route.ts` reads the `awwal_session` cookie, checks `session.superadmin`, and calls `switchWorkspaceClaims` (`packages/core/src/session-claims.ts`). That rewrites the cookie for 14 days (`maxAge: 60 * 60 * 24 * 14`). Nothing is written to the database. A stolen superadmin cookie can open every workspace until `sessionVersion` changes.

Replace that with a short-lived handoff.

1. In the admin app, “Open” calls `POST /v1/admin/impersonate`.
2. The API checks the workspace exists, inserts an `AuditEvent` (**NEW**), and stores a one-time code (hash only, 2 minutes, single use). Reuse `AuthToken` with `kind: "impersonate"` rather than a new table: `email` is the actor, `workspaceId` is the target, `tokenHash` is SHA-256 (`hashAuthToken`), `expiresAt` is now + 2 minutes.
3. The response is `{ url }` pointing at `https://app.getsabbaq.com/enter?code=...`. The code is the raw token. It is not logged.
4. **NEW** `apps/web/src/app/enter/route.ts` posts the code to **NEW** `POST /v1/auth/impersonate`. The API marks the token used, loads the actor, and returns session claims: `superadmin: true`, `workspaceId` set, `role` unchanged, `sessionVersion` from the user.
5. The route sets `awwal_session` with `maxAge` of 15 minutes, `httpOnly`, `sameSite: "lax"`, and `secure` when the origin is HTTPS.
6. The desk shell shows a persistent banner: “Viewing {brandName} as superadmin. Exit.” Exit calls `POST /v1/auth/revoke` (already bumps `sessionVersion`) and clears the cookie.

`switchWorkspaceClaims` remains the pure function that copies claims onto a new workspace id. The route stops calling it from a 14-day cookie. A superadmin who already has a long-lived client session cannot open a workspace by posting to `/api/workspace`. Delete that route in the same PR that removes the page.

Impersonation is read/write on purpose: concierge setup still means fixing hours, agents, and listings for a pilot. The audit row is what makes that acceptable. It is not a read-only view.

## Audit log

**NEW** model `AuditEvent`:

| Column | Notes |
|---|---|
| `id` | `cuid` |
| `actorEmail` | Access email or the signed-in superadmin email |
| `action` | `workspace.create`, `invite.owner`, `webhook.retry`, `impersonate.start`, `impersonate.exit` |
| `workspaceId` | Nullable only for a failed lookup you still want to record |
| `targetId` | Workspace id, invite id, or webhook event id |
| `ip` | From `CF-Connecting-IP` when present, else the socket |
| `meta` | JSON. No tokens, passwords, or message bodies |
| `createdAt` | Default now |

Append-only. No update or delete route. The admin app gets a filterable list later; v1 only needs the rows to exist and a test that impersonation writes one.

Do not put message text, phone numbers, or WhatsApp tokens in `meta`.

## Removing the screens from the client app

In one PR, after the admin app can do the same jobs:

- Delete `apps/web/src/app/(desk)/admin/page.tsx`.
- Remove the Workspaces `NavLink` and the `noWorkspace → /admin` redirect in `shell.tsx`.
- A superadmin with `workspaceId` null who signs in at `app.getsabbaq.com` sees a single line: use the admin app to open a workspace. They do not see brokerage nav items that call tenant APIs (those already 401 with “Workspace required”).
- `permissionFor` returns `"deny"` for `/admin/workspaces`, `/admin/users`, `/admin/invites`, and `/admin/superadmin/webhook-events` when the caller is a normal session. The admin key guard is the only way in.
- Add a test: an owner session receives 403 on `GET /v1/admin/workspaces`, and a superadmin session on the client app also receives 403 once the route is admin-key-only.

`POST /v1/admin/reset` and `POST /v1/admin/sla-check` are not superadmin product features. Reset is the demo seed. SLA check is also triggered from the simulator. Leave them. Do not move them to the admin app.

## Checklist

- [ ] Admin app lists workspaces, creates one, invites an owner, lists webhook rows, and retries one row.
- [ ] Each of those mutations inserts an `AuditEvent` with the Access email.
- [ ] Open workspace issues a 2-minute code and a 15-minute client session.
- [ ] The banner is visible on inbox, settings, and conversations while that session lasts.
- [ ] Exit bumps `sessionVersion` so the cookie dies.
- [ ] `apps/web` has no `/admin` page and no nav link.
- [ ] An owner token cannot call the moved routes.
- [ ] Cloudflare Access still gates `admin.getsabbaq.com` (existing middleware). No new public hostname.
- [ ] Demo mode and `demo.getsabbaq.com` are unchanged.

## [WASEEM-ACTION]

- Confirm the Cloudflare Access application on `admin.getsabbaq.com` still allows only your Google account after the new pages ship. No new Access app is required if the hostname is unchanged.
- If you want a second operator later, add their email in Access. Do not share `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` (`apps/api/src/config.ts`). Those env vars still bootstrap one break-glass user in `DeskService.ensureSuperadmin`. Keep that user. Do not use it as the day-to-day login once Access works.
