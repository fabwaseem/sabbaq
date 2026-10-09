# 02. Auth and signup

A brokerage owner creates their own login. You stop being the person who calls `POST /v1/admin/workspaces` and pastes an invite link.

Password login, invites, and password reset already work. Public signup, email verification, magic links, Google, and multi-workspace membership do not.

## What exists

| Piece | Where | Behaviour |
|---|---|---|
| `User` | `schema.prisma` | `email` is globally unique. `passwordHash` is bcrypt (cost 10). `role` is a string. `superadmin` defaults false. `sessionVersion` starts at 0. `workspaceId` is a single nullable FK. |
| `AuthToken` | `schema.prisma`, `auth.service.ts` | `kind` is `"invite"` or `"reset"`. Only `tokenHash` (SHA-256) is stored. Invite TTL is 7 days (`INVITE_TTL_MS`). Reset TTL is 1 hour (`RESET_TTL_MS`). `usedAt` makes it single-use. |
| Login | `POST /v1/auth/login`, `DeskService.loginUser` | Looks up the email, compares bcrypt, returns claims. Failed attempts are counted. A missing user still runs bcrypt against `DUMMY_PASSWORD_HASH` so timing does not reveal the account. |
| Cookie | `apps/web/src/app/api/login/route.ts` | Name `awwal_session`. Format `v1.<body>.<hex>` HMAC-SHA256 (`signSession`). `httpOnly`, `sameSite: "lax"`, path `/`, 14 days. The claims include `workspaceId`, `role`, `email`, `superadmin`, `sessionVersion`, `exp`. |
| Session check | `resolveProductActor` | Reloads the user and rejects the cookie if `sessionVersion` does not match (`secretsEqual` on the version strings). |
| Revoke | `POST /v1/auth/revoke` | Bumps `sessionVersion`. |
| Forgot / reset | `POST /v1/auth/forgot`, `POST /v1/auth/reset` | Forgot always returns `{ ok: true }`. Reset sets a new hash and bumps `sessionVersion`. |
| Accept invite | `POST /v1/auth/accept` | Password at least 8 characters. Creates the user in the token’s workspace. Rejects the email if a user already exists. |
| Rate limits | `LoginRateLimiter`, `PUBLIC_LIMITS` | Login: 30 failures per IP and 8 per email per 15 minutes. Forgot: 20 per IP and 5 per email. Reset and accept: 10 per IP. Counters live in `RateLimitCounter`. |
| Mail | `deliverAuthMail` | Resend when `RESEND_API_KEY` and `EMAIL_FROM` are set. Otherwise the API returns the raw link to the caller and logs a redacted line. |
| Product UI | `apps/web/src/app/login/login-form.tsx` | Email + password in product mode. EN/AR toggle and light/dark already exist. There is no signup link. |
| Guards | `product-auth.ts`, `access.ts` | Owner: inbox, reply, settings, billing, whatsapp, users. Manager: inbox, reply, settings. Anyone else: nothing. Superadmin flag: everything. |

There is no `Membership` model, no `emailVerifiedAt`, no OAuth subject, no magic-link kind, no captcha, and no disposable-domain check.

The dashboard role is not the WhatsApp roster. `Agent` (`schema.prisma`) is a person the lead is routed to, with a phone. They do not get a login today. Do not conflate the two.

## Roles

Keep the stored strings the code already understands.

| Product word | Stored `Membership.role` | Why |
|---|---|---|
| Owner | `owner` | `canPerform` already grants billing, WhatsApp, and user management. |
| Admin | `manager` | This is the existing manager set: inbox, reply, settings. Adding a second string `"admin"` would miss `canPerform` until every branch is updated. The UI label is “Admin”. The database value stays `manager`. |
| Agent | `agent` (**NEW**) | Inbox and reply only. Add `"agent"` to `canPerform`. No settings, billing, WhatsApp connect, or invites. |

An agent login is optional. The roster `Agent` row remains the routing record (`pickAgent` in `packages/core/src/routing.ts`). Inviting someone as an agent creates a `User` and a `Membership`. It does not automatically create an `Agent` row. The team step of onboarding does that (see [03-onboarding-flow.md](03-onboarding-flow.md)).

Do not invent a viewer role in this track.

## Data model

### `Membership` (**NEW**)

One user, many workspaces. This is the gap `User.workspaceId` cannot express: `User.email` is unique, and `AuthService.inviteInWorkspace` throws “That email already has a login”.

| Column | Notes |
|---|---|
| `id` | `cuid` |
| `userId` | FK `User`, cascade delete |
| `workspaceId` | FK `Workspace`, cascade delete |
| `role` | `owner`, `manager`, or `agent` |
| `createdAt` | |
| `@@unique([userId, workspaceId])` | |
| `@@index([workspaceId])` | |

`User` stays the credential: email, password hash, `superadmin`, `sessionVersion`. Add:

| Column | Notes |
|---|---|
| `emailVerifiedAt` | **NEW**. Null until they prove the address. |
| `googleSub` | **NEW**. Nullable, unique. Set when they use Google. |
| `lastWorkspaceId` | **NEW**. The workspace the next session should open. |

Keep `User.workspaceId` and `User.role` until every reader uses membership. Backfill, dual-read, then drop them in a later migration (see the task list). Dropping them in the first migration will break `resolveProductActor`, `acceptInvite`, and `listUsers`.

### Invite

Do not add a second invite table. `AuthToken` with `kind: "invite"` is the invite. Extend it:

- Allow the email to already belong to a `User`, if that user is not already a member of this workspace.
- On accept, if the user exists and `emailVerifiedAt` is set, insert a `Membership` and do not replace their password.
- If the user does not exist, keep today’s behaviour: create the user and set the password.
- If the user exists but the email is not verified, refuse. That blocks a takeover of an unverified signup.

`AuthToken.workspaceId` and `role` already exist. No new columns required for invites.

**NEW** token kinds on the same model:

| `kind` | TTL | Used for |
|---|---|---|
| `verify` | 24 hours | Email verification |
| `magic` | 15 minutes | Passwordless sign-in |

Same rules: SHA-256 hash, `usedAt`, constant-time compare already used for session versions. Rate-limit `POST` of both like forgot-password.

### Session claims

Add `membershipId` to the signed payload in `signSession` / `signDeskSession`. `resolveProductActor` loads the membership and sets:

- `role` from the membership, not from `User.role`
- `workspaceId` from the membership
- `superadmin` from `User.superadmin` only

A membership role of `owner` must not become superadmin. Superadmin remains the boolean flag, set only by `DeskService.ensureSuperadmin` or a direct database change.

Switching workspace (**NEW** `POST /v1/session/workspace`) is allowed when the user has a membership for the target. It re-signs the cookie. It is not `switchWorkspaceClaims`, which is superadmin-only and returns null otherwise.

## Signup

**NEW** pages on `apps/web`:

- `/signup`
- `/signup/check-email`
- `/verify/[token]`
- `/magic` (request a link; the login page links here)
- Existing `/login`, `/forgot`, `/reset/[token]`, `/invite/[token]` stay.

**NEW** `POST /v1/auth/signup` body:

```json
{ "email": "...", "password": "...", "turnstileToken": "...", "locale": "en" }
```

Server order, all before any insert:

1. Normalise email (`trim` + lower case), same as `normalizeEmail`.
2. Reject if it fails a basic shape check (one `@`, a dot in the domain).
3. Verify the Turnstile token with Cloudflare (`siteverify`). Missing or failed token is 400.
4. Reject disposable domains (see below).
5. Enforce signup rate limits.
6. If the email exists, return the same `{ ok: true }` as a new signup and send nothing that reveals the account. If they are unverified, you may resend a verify token. Do not say “this email is taken”.
7. Otherwise create `User` with `emailVerifiedAt: null`, `superadmin: false`, `workspaceId: null`, `role: "owner"` (legacy column, unused once membership exists), bcrypt cost 10, password length at least 8 and at most 200.
8. Issue a `verify` token and send it through `deliverAuthMail`.

No workspace is created at signup. Workspace creation is the next step, and it requires a verified email. That keeps abandoned signups from creating empty brokerages.

**NEW** `POST /v1/workspaces` (session required, email verified):

```json
{ "name": "...", "brandName": "...", "slug": "...", "locale": "en" }
```

- Reuse the slug rules in `DeskService.createWorkspace` (lower case, `[a-z0-9-]`, collapsed hyphens).
- Reuse the default hours, `shadowMode: true`, `timezone: "Asia/Dubai"`, `languages: ["en", "ar"]`, empty areas, empty manager phone.
- Create a `Membership` with `role: "owner"`.
- Set `lastWorkspaceId`.
- Re-sign the session so `workspaceId` is set.
- Record acceptance of terms and the DPA: **NEW** columns `termsAcceptedAt`, `termsVersion`, `dpaAcceptedAt`, `dpaVersion` on `Workspace`, plus the user id and IP on an `AuditEvent` (`action: "legal.accept"`). Do not let the client send the version string that gets stored; the server writes the current version constant.

A user may create more than one workspace. Cap unverified-plan workspaces at 3 per user so a script cannot mint hundreds. Paid workspaces do not count toward that cap.

Google is optional and can ship a PR later. It is not required for the first signup.

### Google sign-in (**NEW**)

- Authorization-code flow on the API, not a client secret in the browser bundle.
- **NEW** env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, redirect `https://app.getsabbaq.com/auth/google/callback`.
- On success, if `googleSub` matches a user, sign them in.
- If the Google email matches a verified user, set `googleSub` and sign them in.
- If the email matches an unverified user, refuse and tell them to finish the email link. Do not attach Google to an unverified row.
- If the email is new, create the user with `emailVerifiedAt` set (Google has verified it) and `passwordHash` set to a random hash they do not know. They can add a password later from settings.
- Still require Turnstile on the button’s POST, and still reject disposable domains.

### Magic link (**NEW**)

`POST /v1/auth/magic` with email + Turnstile token. Always `{ ok: true }`. If the user exists and is verified, send a `magic` token. Accepting it signs a session and does not change the password. Unverified users get a verify mail instead, still with `{ ok: true }`.

Password login stays. Existing pilot users keep using it.

## Email verification

- Mail subject and body in EN and AR, chosen from `locale` stored on the token. Add an optional `locale` column on `AuthToken`, or encode it only in the mail you send and not in the database. A column is simpler.
- The link is `${APP_ORIGIN}/verify/${token}` via `appOrigin()`.
- `POST /v1/auth/verify` sets `emailVerifiedAt` if null, marks the token used, and signs the user in.
- Resend is `POST /v1/auth/verify/resend`, limited like forgot-password.
- WhatsApp connect (`POST /v1/whatsapp/signup`) and go-live refuse with 403 when `emailVerifiedAt` is null.

## Captcha, rate limits, disposable email

Turnstile widgets on signup, magic-link request, forgot-password, and resend-verification. Server-side `siteverify` only. The dashboard login of an existing password user does not need Turnstile in v1; the login limiter is already there. Add Turnstile to login as well if the limiter starts tripping on shared office NATs (30 failures / 15 min / IP is tight for a brokerage on one address). Prefer raising the IP cap for successful-network retries before adding friction to every login.

**NEW** limits in `PUBLIC_LIMITS`, 15-minute window, keys in `RateLimitCounter`:

| Key | Limit |
|---|---|
| `signup:ip` | 10 |
| `signup:email` | 3 |
| `magic:ip` | 20 |
| `magic:email` | 5 |
| `verify:ip` | 10 |

Disposable domains: a checked-in set (a few hundred well-known domains is enough) plus a manual block list in env `SIGNUP_EMAIL_DENY_DOMAINS`. Match the domain after the `@`, including subdomains of a denied domain. Return the same `{ ok: true }` as a real signup so the endpoint is not an oracle, and do not send mail.

## Team invites

Owner-only, same as today (`permissionFor` maps `POST /users/invite` to `users`, and only owners have that action).

Extend the body to `{ email, role }` where `role` is `manager` or `agent`. Owners are not invited from this route. Transferring ownership is out of scope.

The People page is `apps/web/src/app/(desk)/users/page.tsx`. It already lists users, invites a manager, sends a reset, and deletes. Update it for the admin/agent label and for “this person already has a Sabbaq login; they will be added to this workspace”.

Deleting a member removes the `Membership`, not the `User`, when they still belong to another workspace. If it is their last membership, also delete the `User` (today `removeUser` deletes the user). Never delete a `superadmin` user (already forbidden).

## Password reset

Keep the current flow. Additions:

- The reset mail is EN/AR from the user’s last locale.
- After a successful reset, existing sessions die because `sessionVersion` increments. Say that on the reset page.
- Do not reveal whether the email exists.

## Session security

Already in place and must stay:

- HMAC cookie, `httpOnly`, `sameSite: "lax"`.
- `sessionVersion` checked on every product request.
- Reset and revoke bump the version.
- Product mode overwrites `x-workspace-id` from the session.

Add:

- `secure: true` on the cookie when `APP_ORIGIN` starts with `https://`. The login route does not set it today.
- Impersonation sessions expire in 15 minutes (see [01-admin-vs-app-separation.md](01-admin-vs-app-separation.md)).
- Signup and verify responses must not echo the password or the raw token except in the non-production path that already returns an invite link when mail is unconfigured. Production (`RESEND` configured) never returns a link.
- Keep the cookie name `awwal_session` so existing pilot cookies keep parsing. Renaming it logs everyone out for no product gain.

Logout already exists at `apps/web/src/app/api/logout/route.ts`. It should also call `POST /v1/auth/revoke` so a copied cookie cannot be replayed. Confirm the route does that; if it only clears the browser cookie, add the revoke call.

## Tenant isolation tests

Extend the tests that already exist:

- `apps/api/test/workspace-scope.test.ts`
- `apps/api/test/product-scope.integration.test.ts` (runs when `SABBAQ_SCOPE_INTEGRATION=1`, which CI sets)
- `apps/api/test/product-auth.test.ts`
- `packages/core/test/access.test.ts`
- `packages/core/test/session-claims.test.ts`

Add cases, not a new framework:

| Case | Expected |
|---|---|
| Owner of workspace A calls `GET /v1/settings` with a session for A | 200 for A only |
| Same token, body or header claiming B’s id | Still A. Header is ignored in product mode. |
| User with membership in A and B switches to B | Session `workspaceId` becomes B. Listings from A are absent. |
| User with only A switches to B | 403 |
| Accept invite for B while signed in as A | Membership B is created. A is unchanged. |
| Signup cannot set `workspaceId` or `superadmin` | Both ignored |
| Agent role calls `PUT /v1/settings` or `POST /v1/whatsapp/signup` | 403 |
| Manager calls `POST /v1/users/invite` | 403 |
| Knowledge search SQL (once it exists) without `workspace_id` | Test fails if the helper does not bind it. See [06-ai-knowledge-base-rag.md](06-ai-knowledge-base-rag.md). |

`User` and `AuthToken` are in `TENANT_MODELS` (`workspace-scope.ts`). A membership lookup during login must keep using `withSystemScope`, as `loadUser` does today. If you add `Membership` to `TENANT_MODELS`, login will throw before a workspace is known. Look memberships up under system scope, then enter `withWorkspace` for the chosen one.

## Migration of existing users

One additive migration:

1. Create `Membership`, `emailVerifiedAt`, `googleSub`, `lastWorkspaceId`.
2. For each `User` with a non-null `workspaceId`, insert a membership copying `role` (if the role is not `owner` or `manager`, set `manager` and log the id).
3. Set `emailVerifiedAt = createdAt` for those users. They were invited by you; do not lock them out.
4. Set `lastWorkspaceId = workspaceId`.
5. Leave `User.workspaceId` and `User.role` in place and keep writing them on invite accept until the dual-read PR removes the reads.

Superadmin rows with `workspaceId` null get no membership. They still sign in. The client app shows the “open a workspace from the admin app” state from doc 01.

Existing unused invite tokens keep working. Accept-invite writes a membership and still sets the legacy columns.

No destructive migration in this milestone.

## EN and AR

The login form already has an EN/ع toggle (`usePrefs`, cookie `sb-locale`) and the root layout sets `dir` and `lang`. Signup, verify, magic, forgot, and reset use the same provider. Do not build a second i18n stack.

- Strings go in `apps/web/src/lib/i18n.ts` next to the existing `copy()` map.
- Arabic pages use `dir="rtl"`. Email addresses, passwords, and one-time codes stay `dir="ltr"` inside `<bdi>`.
- Mail has two bodies. Verification links are identical.
- Errors from the API are English today (`BadRequestException` messages). For these auth routes, return a stable `code` (`invalid_email`, `weak_password`, `rate_limited`) and let the client pick the string. Do not translate by matching English substrings.

The marketing site is already locale-prefixed (`apps/site`). Its trial button links to `https://app.getsabbaq.com/signup?locale=en` or `ar`. The signup page reads that query once and sets `sb-locale`.

## Checklist

- [ ] New user signs up, verifies, creates a workspace, and lands in the wizard as owner.
- [ ] Duplicate email returns the same response as a new email.
- [ ] Disposable domain does not create a row.
- [ ] Turnstile failure creates nothing.
- [ ] Magic link signs in a verified user and does not work twice.
- [ ] Google sign-in is off until the env vars exist, and the password path still works.
- [ ] An existing pilot user can still log in with their password and sees their workspace.
- [ ] A second workspace can be created by the same user, and the switcher changes the data on screen.
- [ ] Inviting an email that already has an account adds a membership.
- [ ] Agent cannot open settings. Manager cannot invite. Owner can.
- [ ] Isolation tests above are in CI.
- [ ] EN and AR signup both set `dir` correctly and a password field stays LTR.

## [WASEEM-ACTION]

- Cloudflare Turnstile site key and secret for `app.getsabbaq.com`.
- Google OAuth client (consent screen can stay in testing until you want the button public). Authorized redirect: `https://app.getsabbaq.com/auth/google/callback`.
- Confirm `RESEND_API_KEY`, `EMAIL_FROM`, and `APP_ORIGIN=https://app.getsabbaq.com` are set on the product API. The mailer already no-ops without them, and signup must not ship in that state.
