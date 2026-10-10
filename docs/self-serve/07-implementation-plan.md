# 07. Implementation plan

Thirty-six PR-sized tasks. One task is one PR. Do them in the order below unless a dependency says you can overlap. Sizes are for one person who already knows this repo, including tests:

| Size | Hours |
|---|---|
| S | about 8 |
| M | about 16 |
| L | about 28 |

Nothing here is a calendar promise. The hour totals are at the bottom, with a week-by-week reading at 35 hours a week.

Prices, trial length, and the founding window come from the approved pricing note (9 Oct 2026). Behaviour that is not in the repo yet is marked **NEW** in the earlier docs. This file does not repeat those specs. It says what to touch and when you are done.

Already in the repo from #35–#42: lead CSV export (`GET /v1/leads/export`), `ConsentEvent` (`GET /v1/consent/export`), the 24-hour window (`serviceWindowIsOpen`), templates v2 in `packages/core/src/templates.ts`, and the weekly report (`GET /v1/reports/weekly`). Later steps use these as they are.

## Milestone map

```mermaid
flowchart LR
  M1["M1 Auth and signup"] --> M2["M2 Onboarding core"]
  M2 --> M6["M6 Go-live and polish"]
  M1 --> M4["M4 WhatsApp"]
  M1 --> M5["M5 Paddle"]
  M2 --> M3["M3 Knowledge base"]
  M4 --> M6
  M5 --> M6
  M3 --> M6
```

M3 can start at SS-17 as soon as you are willing to change the Postgres image. It does not block the first shadow draft. M4 and M5 do not block each other. M6 is the last pass, not the place where the feature is invented.

## M1. Auth and signup

### SS-01. Superadmin screens in the admin app

- **Scope.** Workspaces list, create, owner invite, webhook inbox and retry, inside `apps/admin`. New admin-key routes. The client app still works until SS-03.
- **Files.** `apps/admin/src/app/` (new pages and actions), `apps/admin/src/lib/api.ts`, `apps/api/src/admin-demo.controller.ts` or a sibling controller, `apps/api/src/admin-demo.ts` (guard reuse).
- **Migration.** None.
- **Tests.** Admin API key required. Missing actor email rejected. A workspace created here matches `DeskService.createWorkspace` defaults (`shadowMode: true`, `Asia/Dubai`).
- **Acceptance.** From `admin.getsabbaq.com` you can list, create, invite, and retry a dead letter. The browser never sees `ADMIN_API_KEY`.
- **Size.** L
- **Depends on.** Nothing.
- **[WASEEM-ACTION].** Confirm Cloudflare Access on `admin.getsabbaq.com` still allows only your Google account after the new pages exist.

### SS-02. Audit log and short-lived open-workspace

- **Scope.** `AuditEvent`. Impersonation code via `AuthToken` kind `impersonate`. `POST /v1/admin/impersonate` and `POST /v1/auth/impersonate`. Enter route on the client app. 15-minute cookie. Banner and exit.
- **Files.** `apps/api/prisma/schema.prisma`, `apps/api/src/auth.service.ts`, new admin route, `apps/web/src/app/enter/`, `apps/web/src/components/shell.tsx`, `packages/core/src/session-claims.ts`.
- **Migration.** Additive (`AuditEvent` only if you do not reuse `AuthToken`. Prefer reusing `AuthToken` and then this migration is only `AuditEvent`).
- **Tests.** Code cannot be used twice. Expired code fails. Non-superadmin cannot mint one. Audit row written. Exit bumps `sessionVersion`.
- **Acceptance.** Open from the admin app lands in that workspace for 15 minutes with the banner. A second use of the same code fails.
- **Size.** M
- **Depends on.** SS-01

### SS-03. Remove superadmin UI from the client app

- **Scope.** Delete the `/admin` page and the nav link. Session routes for workspace admin return 404 in product mode. Superadmin with no workspace sees a one-line pointer to the admin app.
- **Files.** `apps/web/src/app/(desk)/admin/page.tsx` (delete), `apps/web/src/components/shell.tsx`, `apps/web/src/app/api/workspace/route.ts` (delete), `apps/api/src/product-auth.ts`, `apps/api/src/desk.controller.ts`.
- **Migration.** None.
- **Tests.** Owner receives 403 on the old list. Superadmin session on the client app receives 403 on `GET /v1/admin/workspaces`. Demo mode unchanged (`product-mode` tests).
- **Acceptance.** `app.getsabbaq.com/admin` is a 404. Creating a workspace is only possible from the admin app or, after SS-05, from signup.
- **Size.** S
- **Depends on.** SS-01, SS-02

### SS-04. Membership and role backfill

- **Scope.** `Membership`. `emailVerifiedAt`, `googleSub`, `lastWorkspaceId`. Dual-write `User.workspaceId` and `User.role`. Session gains `membershipId`. `canPerform` learns `agent` (inbox and reply only).
- **Files.** `schema.prisma`, `apps/api/src/auth.service.ts`, `apps/api/src/product-auth.ts`, `apps/api/src/signed-session.ts`, `apps/web/src/lib/session.ts`, `packages/core/src/access.ts`, `packages/core/src/session-claims.ts`, `apps/api/src/workspace-scope.ts` (do not add `Membership` to `TENANT_MODELS`).
- **Migration.** Additive. Backfill one membership per user who has a workspace. Existing users get `emailVerifiedAt = createdAt`. Do not drop `User.workspaceId`.
- **Tests.** Extend `packages/core/test/access.test.ts` and `apps/api/test/product-auth.test.ts`. Agent cannot `PUT /settings`. Isolation test: two memberships, switch, no cross-read.
- **Acceptance.** A pilot user logs in and sees the same workspace as before. A user with two memberships can switch. Login still uses `withSystemScope`.
- **Size.** M
- **Depends on.** Nothing. Can run beside SS-01.

### SS-05. Signup, verification, create workspace

- **Scope.** `POST /v1/auth/signup`, verify token kind, `/signup` and `/verify/[token]`, `POST /v1/workspaces`, terms and DPA stamps.
- **Files.** `apps/api/src/auth.service.ts`, `apps/api/src/desk.controller.ts`, `apps/api/src/desk.service.ts` (`createWorkspace`), `apps/api/src/mailer.ts`, `apps/web/src/app/signup/`, `apps/web/src/app/verify/`, `apps/web/src/lib/i18n.ts`, `apps/web/src/app/login/login-form.tsx` (link).
- **Migration.** Additive columns on `Workspace`: `termsAcceptedAt`, `termsVersion`, `dpaAcceptedAt`, `dpaVersion`. Optional `locale` on `AuthToken`.
- **Tests.** `apps/api/test/signup.test.ts` (the file exists; extend it). Duplicate email does not reveal the account. Unverified user cannot `POST /workspaces`. Password shorter than 8 fails. Slug collision fails.
- **Acceptance.** A new person verifies, creates a workspace, and lands authenticated as owner with `shadowMode: true`.
- **Size.** L
- **Depends on.** SS-04
- **[WASEEM-ACTION].** `RESEND_API_KEY`, `EMAIL_FROM`, and `APP_ORIGIN=https://app.getsabbaq.com` are set on the product API before this PR is deployed.

### SS-06. Magic link

- **Scope.** Kind `magic`, 15 minutes, single use. Login page link. Always `{ ok: true }`.
- **Files.** `auth.service.ts`, `desk.controller.ts`, `mailer.ts`, `apps/web/src/app/magic/`, `login-form.tsx`.
- **Migration.** None if `kind` stays a string.
- **Tests.** Second use fails. Unverified email does not get a session. Rate limit matches the forgot-password shape.
- **Acceptance.** A verified user signs in without a password. An unknown email gets the same response and no session.
- **Size.** S
- **Depends on.** SS-05

### SS-07. Turnstile, disposable domains, signup limits

- **Scope.** Server-side siteverify. Deny-domain list. New `PUBLIC_LIMITS` keys.
- **Files.** `apps/api/src/rate-limit.ts`, `apps/api/src/desk.controller.ts`, new `apps/api/src/signup-abuse.ts`, signup and magic forms.
- **Migration.** None (`RateLimitCounter` already exists).
- **Tests.** Bad token creates no user. Denied domain creates no user. The 11th signup from one IP in the window returns 429 with `Retry-After`.
- **Acceptance.** The four forms in doc 02 send a token and the API rejects a missing one.
- **Size.** M
- **Depends on.** SS-05
- **[WASEEM-ACTION].** Turnstile site key and secret for `app.getsabbaq.com`.

### SS-08. Google sign-in

- **Scope.** Code flow. Link a verified email. Refuse an unverified one. Create a user with a random password hash when the email is new.
- **Files.** New `apps/api/src/google-auth.ts`, `auth.service.ts`, `apps/web/src/app/auth/google/`, `config.ts`.
- **Migration.** None (`googleSub` landed in SS-04).
- **Tests.** Unverified local user is not linked. New Google email is created verified. State parameter mismatch is rejected.
- **Acceptance.** The button is hidden when `GOOGLE_CLIENT_ID` is unset. Password login still works.
- **Size.** M
- **Depends on.** SS-05
- **[WASEEM-ACTION].** Google OAuth client. Redirect `https://app.getsabbaq.com/auth/google/callback`.

### SS-09. Switcher, invites for existing users, agent role in the UI

- **Scope.** `POST /v1/session/workspace`. Invite path creates a membership when the email exists and is verified. People page labels manager as Admin and can invite an agent.
- **Files.** `auth.service.ts`, `desk.controller.ts`, `apps/web/src/app/(desk)/users/page.tsx`, `shell.tsx`, `apps/web/src/lib/i18n.ts`.
- **Migration.** None.
- **Tests.** Invite of an existing email does not 400. Invite of an unverified email 400s. Last membership delete removes the user. A superadmin user is not deleted. Cross-workspace switch isolation.
- **Acceptance.** One person belongs to two workspaces and the inbox changes when they switch. An agent login can reply and cannot open settings.
- **Size.** M
- **Depends on.** SS-04, SS-05

## M2. Onboarding core

### SS-10. Wizard shell and checklist

- **Scope.** `OnboardingState`. The seven routes. Progress bar. Lazy row for old workspaces. Checklist card on the inbox.
- **Files.** `schema.prisma`, new `apps/api/src/onboarding-state.ts`, `desk.controller.ts`, `apps/web/src/app/(desk)/onboarding/`, `apps/web/src/app/(desk)/page.tsx`.
- **Migration.** Additive.
- **Tests.** Refresh keeps `currentStep`. Unknown step id is 400. Agent role gets 403 on PUT.
- **Acceptance.** A new workspace opens on `profile`. An old pilot workspace gets a checklist, not a forced blank wizard, and steps with data are marked complete.
- **Size.** M
- **Depends on.** SS-09

### SS-11. Profile step

- **Already shipped (#42).** `Workspace.closedDates` and `isAfterHours` exist. `generateViewingSlots` skipping those dates, including Ramadan hours, lands in this viewing-flow change, not #42. This step is the profile UI and validation for `licenceNumber`, `licenceDeferred`, and `logoKey`.
- **Scope.** Licence, holidays, logo key (logo upload can be a disabled control until SS-20). Hours and areas through `PUT /v1/settings`.
- **Files.** `schema.prisma` (`licenceNumber`, `licenceDeferred`, `logoKey`), `desk.service.ts` (`updateSettings`), onboarding profile page, `settings-form.tsx` if it shares the form.
- **Migration.** Additive: `licenceNumber`, `licenceDeferred`, `logoKey`. `closedDates` is already applied.
- **Tests.** Area still required to leave shadow (existing error). Holiday removes that date from generated slots. Licence stores digits only.
- **Acceptance.** Saving the step marks `profile` complete only when an area and a licence (or deferred) are present. Timezone is shown as Asia/Dubai and is not editable.
- **Size.** M
- **Depends on.** SS-10

### SS-12. Team step

- **Scope.** Wizard UI over `POST/PATCH /v1/agents` and `POST /v1/agents/import`. Fallback, manager, approver, SLA. `specialities` column stored and not yet used by `pickAgent`.
- **Files.** `schema.prisma` (`Agent.specialities`), `packages/core/src/agents-csv.ts` (optional column), `desk.service.ts`, onboarding team page.
- **Migration.** Additive.
- **Tests.** Existing `agents-csv` tests still pass. Complete fails with no fallback. Trial cap of 5 agents returns `plan_limit` once SS-27 exists; until then enforce 5 in this step for workspaces with `plan` null.
- **Acceptance.** CSV dry-run shows row errors and writes nothing. Apply then lists the agents. Manager phone is required to complete.
- **Size.** M
- **Depends on.** SS-11

### SS-13. Listings step

- **Scope.** Wizard over CSV and `import-url`. **NEW** `POST /v1/listings` and `PATCH`. Permit columns and template headers. Feed URL column and a job that errors clearly on an unknown XML body. Do not invent a Property Finder schema.
- **Files.** `schema.prisma`, `packages/core/src/listings-csv.ts`, `apps/api/src/listing-csv-url.ts`, `desk.controller.ts`, `desk.service.ts`, `apps/api/src/webhook-jobs.ts` (schedule), onboarding listings page.
- **Migration.** Additive: `Listing.permitNumber`, `Listing.permitExpiresOn`, `Workspace.listingFeedUrl`, `Workspace.listingFeedStatus`, `Workspace.listingFeedError`.
- **Tests.** Existing listings CSV tests. Missing permit is a warning, not a hard row error. `safe-url` still blocks a private host. Manual create validates `purpose`.
- **Acceptance.** A published-CSV URL dry-run works. An unknown XML feed sets `listingFeedStatus = error` and does not wipe listings. Skip is stored and the checklist says prices will not be quoted.
- **Size.** L
- **Depends on.** SS-10
- **Split.** If this is too large for one PR, ship CSV, URL, and manual add first (M), then permit columns plus the feed job (M).

### SS-14. Persona step

- **Scope.** FAQ editor (already on settings), tone, do-not-say, read-only list of `classifyGuardrail` triggers. No playground yet (SS-22).
- **Files.** `schema.prisma` (`tone`, `doNotSay`), `desk.service.ts`, `apps/api/src/llm-prompt.ts`, onboarding knowledge page (persona half).
- **Migration.** Additive.
- **Tests.** A `doNotSay` phrase in a fixture draft is flagged by the new guard function. Prompt snapshot test shows the tone line. Built-in guards are not toggleable from the API.
- **Acceptance.** Saving one FAQ completes the step, or an explicit hand-off confirmation does. `matchFaq` still answers that FAQ in the simulator.
- **Size.** M
- **Depends on.** SS-10

### SS-15. Go-live gates

- **Scope.** `onboardingCompletedAt`. `updateSettings` rejects `shadowMode: false` when the live checklist fails. Shell toggle surfaces the error. Shadow start sets the timestamp.
- **Files.** `desk.service.ts`, `shell.tsx`, onboarding golive page, `onboarding-state.ts`.
- **Migration.** Additive (`onboardingCompletedAt`).
- **Tests.** Clear areas while leaving shadow still 400s (existing). Trial workspace (or `plan` null) cannot leave shadow. Missing approver phone cannot leave shadow. Shadow start succeeds with listings skipped.
- **Acceptance.** The live button lists every failing row with a link. The shadow button records completion.
- **Size.** M
- **Depends on.** SS-11, SS-12, SS-14

### SS-16. Onboarding analytics

- **Scope.** `AnalyticsEvent` and a helper that never throws. Emits from the onboarding API.
- **Files.** `schema.prisma`, new `apps/api/src/analytics.ts`, onboarding controller.
- **Migration.** Additive.
- **Tests.** A thrown insert does not fail the complete call. Properties fixture has no email or phone keys.
- **Acceptance.** Completing a step writes one `onboarding_step_completed` row.
- **Size.** S
- **Depends on.** SS-10

## M3. Knowledge base

### SS-17. pgvector and tables

- **Scope.** Extension, three tables, Prisma `Unsupported` vector, `TENANT_MODELS` updated. No ingest yet.
- **Files.** `schema.prisma`, new migration SQL (`CREATE EXTENSION IF NOT EXISTS vector`), `workspace-scope.ts`, CI workflow image if the stock `postgres:16` image has no pgvector.
- **Migration.** Additive. Confirm a restore of a dump that includes the extension.
- **Tests.** Migration applies in CI. Inserting a chunk for workspace A under B’s scope throws.
- **Acceptance.** `\dx` shows `vector`. A chunk row round-trips a 1024-dimension vector.
- **Size.** M
- **Depends on.** Nothing in product code. The image change is required before merge.
- **Note.** Not a Meta/Paddle/Cloudflare action. Whoever has the VPS (you, if that is you) swaps the image and takes the backup first.

### SS-18. Chunk, embed, FAQ migration

- **Scope.** Queue `knowledge-ingest`. Hash skip. `text-embedding-3-large` at 1024 dimensions. `CostEvent.conversationId` becomes nullable. One-shot FAQ copy from `Workspace.faqs`.
- **Files.** `schema.prisma`, new `apps/api/src/knowledge-ingest.ts`, `webhook-jobs.ts`, `apps/api/src/openai.ts`, `packages/core/src/language.ts` (strip tatweel in the chunker, do not change `normalize` behaviour for guardrails without a test).
- **Migration.** Additive, plus nullable `conversationId` on `CostEvent` (additive in the sense that existing rows stay valid; this is not a drop).
- **Tests.** Same text twice does not call the embed function the second time (injected client). FAQ job creates a source. Failed extract sets `error` and the job does not spin.
- **Acceptance.** A note saved through the API is status `ready` and has chunks.
- **Size.** M
- **Depends on.** SS-17

### SS-19. Hybrid search, tool, grounding, citations

- **Scope.** `searchKnowledge` with the workspace id bound. RRF. `search_knowledge` tool that ignores a model-supplied workspace id. Grounding guard. `Message.meta.sources`. Permit filter on `search_listings` if SS-13 has landed.
- **Files.** `apps/api/src/knowledge-search.ts`, `packages/core/src/tools.ts`, `packages/core/src/reply-guards.ts`, `apps/api/src/llm-prompt.ts`, `desk.service.ts` (persist meta).
- **Migration.** None if SS-17 created the indexes. HNSW and GIN indexes belong in SS-17’s migration; add them here only if they were deferred.
- **Tests.** Integration: workspace B’s chunk is absent. Unit: price digits not in the listing result trip the guard. SQL injection string stays a parameter.
- **Acceptance.** A simulator turn that needs a FAQ can cite the FAQ title in `Message.meta`. A made-up price is not stored as a sendable draft.
- **Size.** L
- **Depends on.** SS-18

### SS-20. File uploads

- **Scope.** PDF and DOCX to R2. Page cap. Unconfirmed payment-plan draft excluded from retrieval.
- **Files.** New `apps/api/src/object-store.ts`, ingest, onboarding knowledge page.
- **Migration.** None beyond source `config` JSON.
- **Tests.** Non-PDF rejected. Over the page cap rejected. Unconfirmed chunk is not in search results.
- **Acceptance.** A text-layer PDF becomes searchable chunks. A scanned file without a vision key fails with “No text found”, not a 500.
- **Size.** M
- **Depends on.** SS-18
- **[WASEEM-ACTION].** Cloudflare R2 bucket for knowledge objects, separate from backups. Env: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. Optional `R2_JURISDICTION` (`eu` or `fedramp`; unset or `default` keeps the standard host) and optional `R2_ENDPOINT` (full S3 endpoint; wins over the jurisdiction host). An unknown jurisdiction stops the API at startup.

### SS-21. Website crawl

- **Scope.** One seed URL, robots, same-host, portal hosts refused, weekly job, plan page cap.
- **Files.** `knowledge-ingest.ts`, `safe-url.ts` (reuse, do not weaken), onboarding page.
- **Migration.** None.
- **Tests.** Redirect to a loopback address fails. `bayut.com` fails. Unchanged page does not re-embed.
- **Acceptance.** A 10-page fixture site (local test server) produces chunks and a second crawl skips them.
- **Size.** M
- **Depends on.** SS-18

### SS-22. Playground and knowledge eval

- **Scope.** `POST /v1/playground/turn` does not write a `Conversation` and does not send. Eval file with retrieval cases that run without an API key.
- **Files.** `desk.controller.ts`, onboarding knowledge page, `packages/core/test/knowledge-eval-set.ts`, `packages/core/test/eval.test.ts` or a sibling.
- **Migration.** None.
- **Tests.** The eval file is part of `pnpm --filter @sabbaq/core test`. No network. Cross-tenant case is in the API integration test from SS-19, not duplicated here.
- **Acceptance.** The wizard shows the draft and the source titles. CI is green without `OPENAI_API_KEY`.
- **Size.** M
- **Depends on.** SS-19

## M4. WhatsApp connect

### SS-23. Wizard step over Embedded Signup

- **Scope.** Pre-checks copy, coexistence and new-number buttons, error mapping, require verified email. Refuse `complete` in product mode when v2 encryption is off.
- **Files.** `apps/web/src/lib/use-embedded-signup.ts` (reuse), onboarding whatsapp page, `apps/api/src/onboarding.ts`, settings screen so the current connect UI does not rot.
- **Migration.** None.
- **Tests.** Existing disconnect test still passes. `v2Configured() === false` in product mode returns 503 before any Meta call. Another workspace’s phone id returns 400.
- **Acceptance.** Both launch modes post the code to `POST /v1/whatsapp/signup`. Cancel leaves no row. The step completes only when `tokenStatus` is `ok` or `expiring`.
- **Size.** M
- **Depends on.** SS-10
- **[WASEEM-ACTION].** Meta allowed domains and OAuth redirect for `https://app.getsabbaq.com`. Confirm the Embedded Signup config token lifetime. Finish one popup with the test number on the product origin.

### SS-24. Follow-up and viewing-reminder templates

- **Already shipped (#40, #41).** `lead_followup_v2` and `viewing_reminder_v2` (EN and AR) are in `packages/core/src/templates.ts`, with the 24-hour window. This step is wizard submit and sync.
- **Scope.** Wizard submits and syncs those templates. Pass Meta example values when the body has `{{`.
- **Files.** `packages/core/src/templates.ts`, `apps/api/src/whatsapp.ts` (`createMessageTemplate`), `packages/core/test/templates.test.ts`.
- **Migration.** None (`WhatsAppTemplate` already exists).
- **Tests.** Example payload is present for a variable body and absent for the old static bodies. Submit failure on one template does not skip the error report.
- **Acceptance.** After connect, the six old templates and the four new rows are stored with a status string from Meta.
- **Size.** M
- **Depends on.** SS-23
- **[WASEEM-ACTION].** Accept the Arabic wording before the first real submit. Template approval itself is per WABA and happens after submit.

### SS-25. More than one number

- **Scope.** Drop unique on `workspaceId` and `wabaId`. Add `label` and `isPrimary`. Plan cap. Connection list payload with the old flat fields still present for one release.
- **Files.** `schema.prisma`, `onboarding.ts`, `desk.service.ts` (`routeWebhook`), `whatsapp` callers of `findUnique({ where: { workspaceId } })`, settings UI.
- **Migration.** Additive columns, then drop two unique indexes. Not a drop of the table. Backfill `isPrimary`. Partial unique index on `(workspaceId, label)` where label is not null.
- **Tests.** Two phones, one WABA, both route. A WABA-only webhook with two rows is dropped. Starter’s second signup returns `plan_limit`. Disconnect of the primary promotes the other.
- **Acceptance.** Scale workspace holds two numbers. Webhook for each phone hits the right workspace. Reconnect updates the same `phoneNumberId` row.
- **Size.** M
- **Depends on.** SS-23

### SS-26. Disconnect, health banner, test send

- **Scope.** Banner on `expiring` and `invalid`. Reconnect reuses the wizard. `POST /v1/whatsapp/test` with `isTest: true`. Email stages at 14, 7, and 3 days.
- **Files.** `onboarding.ts`, `shell.tsx`, `mailer.ts`, `schema.prisma` (`tokenReminderStage`), scheduler tick in `desk.service.ts` / `webhook-jobs.ts`.
- **Migration.** Additive (`tokenReminderStage`).
- **Tests.** Existing `disconnect.test.ts`. Test send sets `isTest`. Reminder stage does not repeat the same threshold. Invalid token does not send the test.
- **Acceptance.** Disconnect deletes the row even when unsubscribe throws. The banner deep-links to the wizard. A test conversation is excluded from the usage meter (SS-30 asserts that; this task only sets the flag).
- **Size.** M
- **Depends on.** SS-23

## M5. Paddle billing

### SS-27. Plan columns, limits, trial start

- **Scope.** `plan`, `billingStatus`, `paidUntil`, `trialEndsAt`, `shadowForced`, `llmMonthlyCapUsd` set to 10 on trial start. `packages/core/src/plan-limits.ts`. `POST /v1/billing/trial`. Effective shadow is `shadowMode || shadowForced`. No Paddle calls.
- **Files.** `schema.prisma`, `desk.service.ts`, new `apps/api/src/billing.ts`, `packages/core/src/plan-limits.ts`, go-live page.
- **Migration.** Additive.
- **Tests.** Trial cannot set `shadowMode` false. Agent create at 6 on trial returns `plan_limit`. Job flips an expired trial to `canceled` and sets `shadowForced`.
- **Acceptance.** “Start shadow trial” sets the columns and the checklist treats billing as satisfied for shadow, not for live.
- **Size.** M
- **Depends on.** SS-15

### SS-28. Paddle checkout

- **Scope.** Overlay from the billing step and `/billing`. Server picks the price id. `customData.workspaceId`. Checkout hidden unless `BILLING_CHECKOUT_ENABLED` is true.
- **Files.** `billing.ts`, `config.ts`, `apps/web/src/app/(desk)/billing/page.tsx`, onboarding billing step, `apps/web` Paddle.js loader.
- **Migration.** Additive: `paddleCustomerId`, `paddleSubscriptionId`, `paddlePriceId`, `founding`, `priceLockedUntil`.
- **Tests.** Client-sent price id is ignored. Missing env returns 503, not a checkout for $0.
- **Acceptance.** Sandbox overlay opens for Growth monthly and the return URL does not mark the workspace paid by itself.
- **Size.** L
- **Depends on.** SS-27
- **[WASEEM-ACTION].** Paddle sandbox products and the seven price ids. `PADDLE_API_KEY`, `PADDLE_CLIENT_TOKEN`, `PADDLE_ENV=sandbox`. Live approval is SS-33 plus your seller application.

### SS-29. Paddle webhooks

- **Scope.** Signature check, `WebhookEvent` with `provider = paddle` and `dedupeKey = paddle:{eventId}`, worker branch, state machine in doc 05.
- **Files.** `apps/api/src/webhook-inbox.ts`, `webhook-jobs.ts`, `desk.controller.ts` (new public route, `permissionFor` already treats `/webhooks/` as public; add `/webhooks/paddle`), `billing.ts`.
- **Migration.** None. `WebhookEvent.provider` exists.
- **Tests.** Bad signature is 401 and writes nothing. Duplicate event id does not move `paidUntil` twice. `subscription.activated` sets `active` and the plan from the price id. Fixture bodies, no live Paddle.
- **Acceptance.** A sandbox subscription walks `trialing` → `active` → `past_due` → `active` → `canceled` on the internal workspace.
- **Size.** M
- **Depends on.** SS-28
- **[WASEEM-ACTION].** Webhook destination `https://app-api.getsabbaq.com/v1/webhooks/paddle` and `PADDLE_WEBHOOK_SECRET`. Point sandbox at a tunnel or a staging host until production is ready. Do not send live events at a process that still has the sandbox secret.

### SS-30. Usage meter and overage

- **Scope.** Monthly distinct leads from inbound messages, Dubai timezone. `GET /v1/billing`. 80% and 100% notices. One-time overage charge at period end. `isTest` excluded.
- **Files.** `billing.ts`, `packages/core/src/costs.ts` is not the meter (do not overload it). New query next to `desk.service.ts` metrics. `BillingCharge` and `UsageNotice` models.
- **Migration.** Additive.
- **Tests.** Two messages from one lead in a month count once. A message in the next month counts again. Test conversations do not count. Two overage jobs do not create two charges.
- **Acceptance.** The billing page shows usage, cap, and blocks. A forced period end with 150 conversations on Starter (cap 300) charges nothing. With 350 it creates one charge for one block.
- **Size.** M
- **Depends on.** SS-27, SS-29

### SS-31. Dunning, portal, founding spots

- **Scope.** Three-day `past_due` grace, then `shadowForced`. Portal URL endpoint. `FoundingSpot` insert in the same transaction as the flip to `active`, capped at 10, ignored after 31 Dec 2026.
- **Files.** `billing.ts`, billing page, admin workspace list (show plan and status).
- **Migration.** Additive (`FoundingSpot`).
- **Tests.** Day 2 of `past_due` does not force shadow. Day 4 does. The 11th activation does not insert a spot and still activates. Portal route refuses another workspace’s owner.
- **Acceptance.** A recovered payment clears `shadowForced` and does not clear a `shadowMode` the user set themselves. The founding line on the wizard uses the table count.
- **Size.** M
- **Depends on.** SS-29

### SS-32. Guarantee refund record

- **Scope.** No automatic refund. Admin-app form: workspace, month, median you computed, Paddle adjustment id. Writes `AuditEvent` `billing.refund`. The billing page tells the owner which address to write to.
- **Files.** Admin app page, `billing.ts` read-only helper that returns `outcomeReport` inputs for a month so you are not writing SQL by hand.
- **Migration.** None.
- **Tests.** Non-admin cannot post the adjustment id. Meta does not contain the lead’s phone.
- **Acceptance.** You can record an adjustment id against a workspace and see it in the audit list.
- **Size.** S
- **Depends on.** SS-29
- **[WASEEM-ACTION].** The refund itself is a click in Paddle (or their adjustment API, which you run by hand in v1). The app only records it.

## M6. Go-live and polish

### SS-33. Public legal pages and signup CTA

- **Scope.** Refund policy route EN/AR, footer link, terms and privacy no longer look like stubs once copy is supplied. Site trial buttons point at `app.getsabbaq.com/signup?locale=`. Checkout stays behind `BILLING_CHECKOUT_ENABLED` until you say the legal pages are real.
- **Files.** `apps/site/src/app/[locale]/`, `apps/site/src/components/Footer.tsx`, `apps/site/src/lib/plans.ts` only if a link is missing. Do not change the AED numbers.
- **Migration.** None.
- **Tests.** Existing `apps/site/tests/copy.test.ts` and `rendered-copy.test.ts`. Add the refund path to the sitemap test if one asserts the path list.
- **Acceptance.** `/en/pricing`, `/en/terms`, `/en/privacy`, `/en/refund` and the Arabic twins all return 200. Signup CTA carries the locale.
- **Size.** M
- **Depends on.** Nothing in the API.
- **[WASEEM-ACTION].** The legal text. Paddle approval submission after the four pages are live. This PR can ship the routes with a clearly marked draft only on a non-production host. Do not deploy placeholder legal copy to the live site as if it were the policy.

### SS-34. EN and AR pass

- **Scope.** Every new screen uses `copy()` and `sb-locale`. RTL on the wizard. LTR for email, phone, licence, URLs, prices. API errors are codes.
- **Files.** `apps/web/src/lib/i18n.ts`, the new pages, `apps/web/src/app/layout.tsx` only if `dir` is wrong on a route outside the provider.
- **Migration.** None.
- **Tests.** A render test or a unit test that the Arabic signup title is present and the price node is `dir="ltr"`. Manual pass is still required; say so in the PR.
- **Acceptance.** Switching ع on signup, a wizard step, and billing does not leave English-only buttons, and the page is RTL.
- **Size.** M
- **Depends on.** SS-05, SS-10

### SS-35. Lifecycle mail

- **Scope.** Welcome after verify. Trial ending 3 days before `trialEndsAt` and 1 day before. One go-live note when shadow starts. EN/AR. No marketing sequence.
- **Files.** `mailer.ts`, `billing.ts` daily job, `onboarding-state.ts`.
- **Migration.** Additive `Workspace.mailFlags` JSON or a small `MailLog` table so a job retry does not double-send. Prefer `MailLog` (`workspaceId`, `kind`, unique together).
- **Tests.** Second job run does not send twice.
- **Acceptance.** A test workspace with a trial ending in 3 days gets one mail.
- **Size.** S
- **Depends on.** SS-05, SS-27

### SS-36. Empty states and the internal brokerage

- **Scope.** Inbox, listings, knowledge, and billing empty states for a fresh workspace. A scripted API test that walks signup → profile → one agent → one listing CSV → trial start, with WhatsApp mocked.
- **Files.** The desk pages, `apps/api/test/` new file `self-serve-path.test.ts`.
- **Migration.** None.
- **Tests.** That script. It is the regression test for “ready to go” minus Meta and Paddle, which stay mocked.
- **Acceptance.** The script passes in CI. You still do one real run with the Meta test number and a Paddle sandbox card and write down the minutes from signup to first shadow draft. That run is not CI.
- **Size.** M
- **Depends on.** SS-15, SS-23, SS-27
- **[WASEEM-ACTION].** The real Meta test-number run, and the sandbox card run once SS-29 is deployed.

## Timeline

Hour totals, using the sizes above:

| Milestone | Tasks | Hours |
|---|---|---|
| M1 Auth and signup | SS-01–SS-09 | 152 |
| M2 Onboarding core | SS-10–SS-16 | 116 |
| M3 Knowledge base | SS-17–SS-22 | 108 |
| M4 WhatsApp | SS-23–SS-26 | 64 |
| M5 Paddle | SS-27–SS-32 | 100 |
| M6 Go-live and polish | SS-33–SS-36 | 56 |
| Full track | SS-01–SS-36 | 596 |

Recount by size:

- L (28h): SS-01, SS-05, SS-13, SS-19, SS-28. Five tasks, 140 hours.
- M (16h): 26 tasks, 416 hours. (Every task not listed as S or L.)
- S (8h): SS-03, SS-06, SS-16, SS-32, SS-35. Five tasks, 40 hours.

Total about **596 hours**. At 30 hours a week that is about 20 weeks. At 35 hours a week it is about **17 weeks**. At 40 hours a week it is about 15 weeks. That assumes almost no interrupt from pilot support. A week spent on a live brokerage is a week this track does not move.

The product roadmap’s Phase 2 window (early November to late December) is shorter than this full set. Do not compress the full set into that window. Cut instead.

### First unassisted shadow draft

This is the definition of done in the folder README, without RAG, without a second WhatsApp number, without Google, and without a card charge.

| Task | Hours |
|---|---|
| SS-04 Membership | 16 |
| SS-05 Signup | 28 |
| SS-07 Turnstile | 16 |
| SS-10 Wizard shell | 16 |
| SS-11 Profile | 16 |
| SS-12 Team | 16 |
| SS-13 CSV, URL, and manual add only | 16 |
| SS-14 Persona on the existing FAQ | 16 |
| SS-15 Go-live gates | 16 |
| SS-23 WhatsApp step | 16 |
| SS-27 Trial flags, no Paddle | 16 |
| **Total** | **188** |

About **5 to 6 weeks** at 35 hours a week, if Meta’s domain list is already done. Add SS-01 and SS-03 (36 hours) in front if you do not want to keep using `/admin` while you build this. That makes the cut about **6 to 7 weeks**.

Permit columns, XML, knowledge, multi-number, checkout, dunning, and the legal pages follow. Live replies (shadow off) wait until SS-29 has set `billingStatus` to `active` at least once in sandbox and you have turned the flag on in production.

### If you start the week of 13 Oct 2026

At 35 hours a week, only on this track:

| Week of | What finishes |
|---|---|
| 13 Oct | SS-01 in progress |
| 20 Oct | SS-01, SS-02 |
| 27 Oct | SS-03, SS-04, SS-05 in progress |
| 3 Nov | SS-05, SS-06, SS-07 |
| 10 Nov | SS-08, SS-09 |
| 17 Nov | SS-10, SS-11 |
| 24 Nov | SS-12, SS-14 |
| 1 Dec | SS-13 (first half), SS-15. **Shadow path is code-complete here if SS-23 and SS-27 are pulled forward.** |
| 8 Dec | SS-23, SS-27. First real shadow run. |
| 15 Dec | SS-16, SS-17, SS-24 |
| 22 Dec | Short week. SS-26 or pause. |
| 5 Jan 2027 | SS-18, SS-25 |
| 12 Jan | SS-19 |
| 19 Jan | SS-20, SS-21 |
| 26 Jan | SS-22, SS-28 in progress |
| 2 Feb | SS-28, SS-29 |
| 9 Feb | SS-30, SS-31 |
| 16 Feb | SS-32, SS-33, SS-34 |
| 23 Feb | SS-35, SS-36 |

That lands the full set at the end of February 2027. Pulling SS-23 and SS-27 ahead of SS-08 and SS-13’s XML half is how a shadow draft exists in December. Google (SS-08) and the feed job are the pieces to slip.

## Risks

| Risk | What you do |
|---|---|
| Paddle rejects the seller application or takes longer than the build | Ship SS-27 (trial, no card) anyway. Keep `BILLING_CHECKOUT_ENABLED` off. Concierge invoices still work. Do not block shadow mode on Paddle. |
| AED never appears as a Paddle currency | Charge the USD amounts in doc 05. The site already says “about”. Re-check `GET /currencies` once before you create live prices. |
| Meta domain list or the test popup is not done | SS-23 can merge behind a disabled button (`publicConfig().available` is already false when the env is missing). Do not point a customer at it. |
| `User.email` unique plus a half-finished membership migration | SS-04 is additive and dual-writes. Do not drop `User.workspaceId` in the same release as signup. |
| Raw SQL in knowledge search leaks another tenant | SS-19’s integration test is a merge blocker, not a follow-up. One function owns the query. |
| pgvector image and the current dump | Backup first. If the extension will not install, stop SS-17. Do not store vectors in a side database. |
| Webhook inbox shared with Paddle | `provider` is on the row. The admin list must show it (SS-29) so a bad Paddle event is not retried as a WhatsApp message. |
| Trial abuse | Turnstile, disposable domains, 3 unpaid workspaces per user, 100 conversations, USD 10 LLM cap, one number. If trial-to-paid stays under about 30% for four weeks, add a card-upfront Paddle price. Do not build that price now. |
| Going live by toggling shadow in settings | SS-15 and SS-31 both refuse the toggle. The send path checks `shadowForced` as well, so a stale client cannot approve a send. |
| Founding count races | Insert `FoundingSpot` in the same transaction as `billingStatus = active`, with a count check. Two webhooks cannot both take spot 10. |
| Legal stubs | Pricing is live. Terms, privacy, and refund are not good enough for Paddle. SS-33 does not invent the policy text. |
| Scope from the older roadmap (AED 990 Starter, cardless rules that disagree with a later note) | This folder wins on price and on “no card for the shadow trial”. If you change the price, change `plans.ts` and the Paddle price together. |
| One person, pilots, and this track | The December shadow cut is the commitment. The February full set slips a week every week a pilot needs you. That is the plan, not a failure of the plan. |

## Definition of done, mapped to tasks

| Ready-to-go item | Task |
|---|---|
| Verified email and a workspace | SS-05, SS-07 |
| Resumable wizard | SS-10 |
| Profile, team, listings or an explicit skip | SS-11, SS-12, SS-13 |
| A FAQ or an explicit hand-off | SS-14. Full retrieval is SS-18–SS-22 and is not required for the first shadow draft |
| WhatsApp connected and routed | SS-23, SS-26 |
| Trial without a card, live blocked | SS-15, SS-27 |
| Checklist and no blank inbox | SS-10, SS-36 |
| Paid plan, limits, dunning, overage | SS-28–SS-31 |
| Sources in the draft | SS-19, SS-22 |
