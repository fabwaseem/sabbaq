# 13. Implementation plan

Fifty-four PR-sized tasks, AP-01 through AP-54. One task is one PR. Do them in order unless a dependency says you can overlap. Sizes are for one person who already knows this repo, including tests:

| Size | Hours |
|---|---|
| S | about 8 |
| M | about 16 |
| L | about 28 |

Nothing here is a calendar promise. The hour totals are at the bottom, with a reading at 35 hours a week.

Behaviour that is not in the repo yet is marked **NEW** in the earlier docs. This file does not repeat those specs. It says what to touch and when you are done.

Already on `main`, and reused as-is: `AdminApiKeyGuard`, `AdminConsoleController`, `DemoRequest`, `AuditLog`, `AuthService.mintImpersonation`, `WebhookInbox.retry`, `guaranteeReport`, `listWorkspaces`, `withSystemScope`, `PLAN_LIMITS`, `PLAN_PRICES`, `tokenHealth`, `serviceWindowIsOpen`, `DeskService.metrics`, `DeskService.weeklyReport`, `MailLog`.

## Milestone map

```mermaid
flowchart LR
  P0["P0 Foundations AP-01 to AP-12"] --> P1["P1 Overview and workspaces"]
  P0 --> P2["P2 Users"]
  P0 --> P3["P3 Support"]
  P0 --> P4["P4 WhatsApp"]
  P0 --> P5["P5 AI"]
  P0 --> P6["P6 Billing"]
  P0 --> P7["P7 Sales, site, mail"]
  P1 --> P8["P8 System, settings, cutover"]
  P2 --> P8
  P3 --> P8
  P4 --> P8
  P5 --> P8
  P6 --> P8
  P7 --> P8
```

P2 through P7 can run in parallel after P0. They all depend on the session guard and the table component. P8 cutover is last. The rollup (AP-13) can start during late P0 because it does not need the new session, but the overview page should not ship before the guard exists.

AP-03 is numbered with the table work. Merge it after AP-08. A saved view needs an `AdminUser`, and the route needs the session guard.

## Critical path for a usable console

```mermaid
flowchart TD
  AP01["AP-01 Shell"] --> AP02["AP-02 Tables"]
  AP01 --> AP06["AP-06 Admin users"]
  AP06 --> AP07["AP-07 TOTP"]
  AP06 --> AP08["AP-08 Session"]
  AP08 --> AP09["AP-09 RBAC"]
  AP09 --> AP15["AP-15 Workspace list"]
  AP15 --> AP16["AP-16 Workspace detail"]
  AP09 --> AP32["AP-32 Webhooks"]
  AP09 --> AP42["AP-42 Demo desk"]
  AP09 --> AP39["AP-39 Refunds"]
  AP16 --> AP54["AP-54 Cutover"]
  AP32 --> AP54
  AP42 --> AP54
  AP39 --> AP54
```

## P0. Foundations

### AP-01. Console shell

- **Scope.** Tailwind and shadcn inside `apps/admin`. Route group `(console)` with sidebar, top bar, dark/light cookie, English only. Old pages keep `Top`.
- **Files.** `apps/admin/package.json`, `apps/admin/src/app/(console)/layout.tsx`, `apps/admin/src/components/sidebar.tsx`, `apps/admin/src/app/globals.css`, `apps/admin/components.json`. Leave `src/middleware.ts` and `src/app/health/route.ts` alone.
- **API.** None.
- **Migration.** None.
- **UI.** Empty overview route that shows the signed-in Access email from `x-sabbaq-email`. Theme toggle. Sidebar groups with disabled links for screens that are not built.
- **Tests.** `apps/admin/tests/security-headers.test.ts` still passes. A render or unit test that the theme cookie value is only `light` or `dark`.
- **Acceptance.** `pnpm --dir apps/admin typecheck` and `pnpm --dir apps/admin test` pass. `/` still shows the demo desk. `/(console)` shows the sidebar.
- **Size.** L
- **Depends on.** Nothing.
- **Risk.** shadcn’s Tailwind 4 setup fights the admin package’s lack of Tailwind. Pin the versions the shadcn CLI writes and do not upgrade Next past the 15.5 line already in `package.json`.

### AP-02. Server data table

- **Scope.** Shared table: page, pageSize, sort, dir, q, filters. Server-owned query.
- **Files.** `apps/admin/src/components/data-table.tsx`, `apps/admin/src/lib/table-query.ts`, one throwaway `/(console)/dev/table` page you delete in AP-15 if you do not want it to linger. Prefer landing the component without a public page and testing the parser.
- **API.** None yet. The parser is the contract later tasks use.
- **Migration.** None.
- **UI.** Component only.
- **Tests.** `apps/admin/tests/table-query.test.ts`. Page below 1 becomes 1. pageSize outside 25/50/100 becomes 25. `q` over 80 characters is rejected. Unknown filter keys are dropped.
- **Acceptance.** A later screen can import the parser and the table without copying the query string logic.
- **Size.** M
- **Depends on.** AP-01
- **Risk.** Low. The risk is skipping the parser and letting each page invent `?p=`.

### AP-03. Saved views and CSV

- **Scope.** `AdminSavedView`. CSV route shape with a 5,000 row cap.
- **Files.** `schema.prisma`, `apps/api/src/admin/saved-views.ts`, `apps/admin/src/components/data-table.tsx`.
- **API.** `GET` and `POST /v1/admin/saved-views`, `DELETE /v1/admin/saved-views/:id`. CSV is a query flag `format=csv` on later list routes; this task adds the helper `assertExportCap` and the audit action `export.csv`.
- **Migration.** Additive `AdminSavedView`. Not added to `TENANT_MODELS`.
- **UI.** “Save view” and “Export” on the table component, wired to the helper. The export button can 404 until a list exists; the helper’s unit test is the acceptance.
- **Tests.** A second admin cannot read the first admin’s view. Export of 5,001 rows throws `export_too_large`. Audit meta is the resource name and the count.
- **Acceptance.** Views are private. The cap cannot be raised from the query string.
- **Size.** M
- **Depends on.** AP-02, AP-08
- **Risk.** Saved views before the session exists have nowhere to put `adminUserId`. Do not start this PR before the session task.

### AP-04. Command palette

- **Scope.** Cmd-K / Ctrl-K. Jumps to routes that exist. Recent workspaces once AP-15 exists; until then the palette lists routes only.
- **Files.** `apps/admin/src/components/command-palette.tsx`, console layout.
- **API.** None in this PR. AP-27 adds the search endpoint and the palette calls it.
- **Migration.** None.
- **UI.** Palette with the nav groups from the sidebar.
- **Tests.** A unit test that the shortcut helper treats both meta and ctrl as open. Manual: the PR description says you opened it from the keyboard.
- **Acceptance.** The palette does not fetch on every keystroke yet. It filters the local route list.
- **Size.** M
- **Depends on.** AP-01
- **Risk.** Low.

### AP-05. Charts

- **Scope.** shadcn chart wrappers. No live data.
- **Files.** `apps/admin/src/components/charts.tsx`.
- **API.** None.
- **Migration.** None.
- **UI.** A story-style fixture is unnecessary. Export `TimeSeries` and `Stat` for AP-14.
- **Tests.** Typecheck. A unit test that a null series renders the empty label and not `NaN`.
- **Acceptance.** AP-14 can pass `PlatformDay` numbers in without importing Recharts in the page.
- **Size.** S
- **Depends on.** AP-01
- **Risk.** Low.

### AP-06. Admin users and passwords

- **Scope.** `AdminUser`. Bootstrap from env. Password login without TOTP yet. Roles stored, not enforced beyond “disabled cannot log in”.
- **Files.** `schema.prisma`, `apps/api/src/admin/admin-users.ts`, `apps/api/src/config.ts` (read the two bootstrap vars), `apps/admin/src/app/(console)/login/page.tsx`.
- **API.** `POST /v1/admin/session` with email and password. Still behind `AdminApiKeyGuard`. On success it signs a `sabbaq_admin` cookie with `adminUserId`, `role`, and `sessionVersion`. AP-08 adds the `sid` row and the rejection rules. This PR’s cookie is enough to call `GET /v1/admin/me` once AP-09 lands, and AP-08 must merge before any other admin route is deployed.
- **Migration.** Additive `AdminUser`.
- **UI.** Email and password form. No role picker. The bootstrap owner is the only user until AP-09’s invite.
- **Tests.** `apps/api/test/admin-users.test.ts`. Bootstrap does not log the password. Second boot does not reset the hash. Wrong password is 401 and runs bcrypt against a dummy hash, same idea as `DeskService.loginUser`.
- **Acceptance.** Empty table plus the two env vars yields one owner. A second call does not change the password.
- **Size.** L
- **Depends on.** AP-01
- **Risk.** Bootstrap runs on every replica. The insert must be `create` that catches the unique violation, not a check-then-insert that races.
- **[WASEEM-ACTION].** Set `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` on the product API before this deploy.

### AP-07. TOTP and recovery codes

- **Scope.** Enrolment, confirm, recovery codes, grace for the bootstrap owner.
- **Files.** `schema.prisma` (`totpSecretEnc`, `totpConfirmedAt`, `AdminRecoveryCode`), `apps/api/src/admin/admin-totp.ts`, login page.
- **API.** `POST /v1/admin/totp/setup`, `POST /v1/admin/totp/confirm`, `POST /v1/admin/session` gains a `code` field.
- **Migration.** Additive.
- **UI.** QR data as an otpauth URL (the page can render the URL as text if you do not want a QR dependency; a QR is better). Recovery codes shown once.
- **Tests.** Wrong code does not set `totpConfirmedAt`. A used recovery code fails the second time. Secret in the database starts with `v2:` when v2 encryption is on. Grace: owner created 8 days ago without TOTP is 403 `totp_required`.
- **Acceptance.** You can sign in with a code from an authenticator. The plaintext secret is not in the login response after confirm.
- **Size.** M
- **Depends on.** AP-06
- **Risk.** Clock skew. Allow one 30-second step either side, not more.

### AP-08. Admin session

- **Scope.** Harden the AP-06 cookie: purpose string `sabbaq-admin-v1`, `sid`, `AdminSession` row, 12-hour absolute expiry, logout, version bump. Reject cookies that have no `sid`.
- **Files.** `schema.prisma`, `apps/api/src/admin/admin-session.ts`, `apps/api/src/signed-session.ts` (separate sign/verify functions, do not overload brokerage claims), `apps/admin/src/lib/admin-session.ts`, `apps/api/src/desk.guard.ts` (`isAdminKeyPath` includes the new prefix).
- **API.** `POST /v1/admin/session`, `POST /v1/admin/session/logout`. Guard helper used by later controllers.
- **Migration.** Additive `AdminSession`.
- **UI.** Logout in the top bar. Login sets the cookie from the server action.
- **Tests.** A brokerage `awwal_session` is rejected. Bumped `sessionVersion` is rejected. Disabled user is rejected. Cookie flags in the set-cookie helper are httpOnly, lax, and secure when the origin is https.
- **Acceptance.** The browser application tab shows the cookie httpOnly. The network tab does not show `ADMIN_API_KEY`.
- **Size.** L
- **Depends on.** AP-06
- **Risk.** Reusing `signSession` without a purpose string would accept a desk cookie. The test that a desk cookie fails is a merge blocker.

### AP-09. RBAC

- **Scope.** `adminCan` and `@AdminPerm`. Decorator coverage test. `readonly` cannot POST.
- **Files.** `packages/core/src/admin-access.ts`, `packages/core/test/admin-access.test.ts`, `apps/api/src/admin/admin-perm.ts`, a sample `GET /v1/admin/me` that returns email and role.
- **API.** `GET /v1/admin/me`.
- **Migration.** None.
- **UI.** Sidebar hides groups the role cannot read, using the same function. The server layout calls `/v1/admin/me`.
- **Tests.** The matrix in doc 01, including finance without `support.read` and ops without `kill.write`. A controller method without `@AdminPerm` fails the reflection test.
- **Acceptance.** `GET /v1/admin/me` as each role returns that role. A `readonly` POST to a dummy route is 403.
- **Size.** M
- **Depends on.** AP-08
- **Risk.** Drift between the sidebar and the API. The sidebar is not the control. The test is.

### AP-10. Audit viewer

- **Scope.** Extend `AUDIT_ACTIONS` with `admin.login` and `admin.login_failed`. List page.
- **Files.** `apps/api/src/audit.ts`, `apps/api/src/admin/admin-audit.controller.ts`, `apps/admin/src/app/(console)/security/audit/page.tsx` can wait for AP-53; this task’s page is `/(console)/audit`.
- **API.** `GET /v1/admin/audit`. Permission `audit.read`.
- **Migration.** None. Optional index `(actorEmail, createdAt)` if the list is filtered that way now. Add it here.
- **UI.** The shared table. Filters: action, actor, workspace id.
- **Tests.** Login failure writes a row whose meta has no password key. A support session is 403.
- **Acceptance.** Creating a workspace from the old console still writes `workspace.create`, and the new page shows it.
- **Size.** M
- **Depends on.** AP-08
- **Risk.** Low. Do not add an update route.

### AP-11. Feature flags and kill switches

- **Scope.** `FeatureFlag`, `PlatformSetting` for the three kill keys, checks in `deliver`, `llm.ts`, and billing checkout.
- **Files.** `schema.prisma`, `apps/api/src/admin/flags.ts`, `apps/api/src/desk.service.ts` (`deliver`), `apps/api/src/llm.ts`, `apps/api/src/billing.ts` checkout entry.
- **API.** `GET` and `PUT /v1/admin/flags`, `POST /v1/admin/kill`. Permissions `flags.write` and `kill.write`.
- **Migration.** Additive.
- **UI.** Three switches on a small `/(console)/flags` page. The overview replaces this placement in AP-14; keep the page as the editor.
- **Tests.** `apps/api/test/admin-kill.test.ts`. `kill.sends` returns `not_sent` and the Meta client is not called. `kill.checkout` is 503 while `BILLING_CHECKOUT_ENABLED=true`. A flag cannot turn checkout on when the env is false. Ops receives 403 on the kill route.
- **Acceptance.** Flipping `kill.sends` is visible on the next send without a restart. Audit `flag.set` contains the key and the boolean.
- **Size.** M
- **Depends on.** AP-09
- **Risk.** A cached flag would ignore a flip. Read the row on the send path.

### AP-12. Read-only view-as

- **Scope.** `viewOnly` on the impersonation session. Banner and 403 on mutations. The admin button calls the existing mint path.
- **Files.** `packages/core/src/session-claims.ts`, `apps/api/src/signed-session.ts`, `apps/api/src/auth.service.ts`, `apps/api/src/product-auth.ts`, `apps/web/src/components/shell.tsx`, `apps/admin` workspace action (can land on the old workspaces page if AP-15 is not in yet).
- **API.** `POST /v1/admin/impersonate` with the session guard, wrapping the current mint. Old `/v1/admin/console/impersonate` stays until cutover and also sets `viewOnly`.
- **Migration.** None.
- **UI.** “View” opens the returned URL. The desk banner says read-only.
- **Tests.** `POST /v1/conversations/:id/approve` during view-as is 403 `view_only`. `GET /v1/conversations` works. Exit still works. Second use of the code fails (existing test, keep it).
- **Acceptance.** You can read an inbox for 15 minutes and you cannot approve a draft.
- **Size.** M
- **Depends on.** AP-09
- **Risk.** Missing one mutating route. The guard is method-based, not a denylist of paths, so a new POST is covered.

## P1. Overview and workspaces

### AP-13. Daily rollup

- **Scope.** `PlatformDay` and `WorkspaceDay`. Queue `admin-rollup`. Idempotent per day. Includes `leaked` on `WorkspaceDay`.
- **Files.** `schema.prisma`, `apps/api/src/admin/rollup.ts`, `apps/api/src/admin/rollup-sql.ts`, `apps/api/src/webhook-jobs.ts`.
- **API.** `POST /v1/admin/rollups/run` (`system.write`). Until AP-09 is deployed to production you can guard it with the admin key in development only; the merged route uses the session.
- **Migration.** Additive tables and the indexes from doc 12 that this job needs: `Conversation (workspaceId, firstInboundAt)`, `CostEvent (workspaceId, createdAt)`, `Message (createdAt)`.
- **UI.** None.
- **Tests.** `apps/api/test/admin-rollup.test.ts`. Known median via `strictMedian`. `isTest` excluded. Second run replaces, it does not double. A `past_due` workspace contributes 0 to MRR.
- **Acceptance.** One day of fixture data produces one `PlatformDay` whose `leads` you can compute by hand.
- **Size.** L
- **Depends on.** Nothing in the UI. Call it after AP-09 if you want the manual route locked down in the same PR.
- **Risk.** An unbounded conversation scan on the production job. The job filters `firstInboundAt` to that Dubai day. The test fixture has a row outside the day and asserts it is excluded.

### AP-14. Overview page

- **Scope.** The morning dashboard in doc 02, reading rollups plus the live backlog and kill switches.
- **Files.** `apps/api/src/admin/overview.controller.ts`, `apps/admin/src/app/(console)/page.tsx`.
- **API.** `GET /v1/admin/overview`. `overview.read`.
- **Migration.** None.
- **UI.** Stats, four charts, alert list, kill switches for `kill.write`.
- **Tests.** API test: the handler’s Prisma mock is not asked for `conversation.findMany` without a date bound. Support JSON omits the kill controls’ write URL (the page hides them; the API still returns the flag booleans, which are not secret).
- **Acceptance.** A down rollup older than 36 hours shows the alert. MRR matches the latest `PlatformDay`.
- **Size.** M
- **Depends on.** AP-05, AP-09, AP-11, AP-13
- **Risk.** Recomputing metrics in the request because the rollup was empty. Empty rollup shows “No rollup yet” and a button for the owner, not a live full scan.

### AP-15. Workspace list and create

- **Scope.** New list over `listWorkspacesUnscoped` plus the table filters. Create and invite stay the current parsers.
- **Files.** `apps/api/src/admin/workspaces.controller.ts`, `apps/admin/src/app/(console)/workspaces/page.tsx`.
- **API.** `GET` and `POST /v1/admin/workspaces`, `POST /v1/admin/workspaces/:id/invites`. Same bodies as `parseCreateWorkspace` and `parseInvite`.
- **Migration.** None.
- **UI.** Table and the create form. View button calls AP-12.
- **Tests.** Owner invite still audits `invite.owner`. A slug collision is 409. Filters for `billingStatus` do not drop rows that have a null plan when the filter is unset.
- **Acceptance.** You can create a workspace and invite an owner from the new page. The old `/workspaces` page still works.
- **Size.** M
- **Depends on.** AP-02, AP-09, AP-12
- **Risk.** Low.

### AP-16. Workspace detail, identity

- **Scope.** Profile, plan, usage, onboarding. One GET.
- **Files.** `apps/api/src/admin/workspace-detail.ts`, `apps/admin/src/app/(console)/workspaces/[id]/page.tsx`.
- **API.** `GET /v1/admin/workspaces/:id`.
- **Migration.** None.
- **UI.** Those four sections. Others render “Not loaded” until their PR, or you ship the page with only these sections and add headings in later PRs. Prefer the second, so the page does not claim data it did not fetch.
- **Tests.** A workspace id that does not exist is 404. The JSON has no key ending in `Enc`. Usage uses the billing meter’s test exclusion.
- **Acceptance.** A pilot workspace shows its plan, token-less profile, and onboarding step.
- **Size.** M
- **Depends on.** AP-15
- **Risk.** The detail query fans out into a dozen includes and times out. This PR’s payload is four sections, not the whole document.

### AP-17. Workspace detail, WhatsApp and people

- **Scope.** Connections, templates, agents, members, added to the same GET.
- **Files.** `workspace-detail.ts`, the detail page.
- **API.** The same GET grows. Do not add a second endpoint.
- **Migration.** None.
- **UI.** Four sections. Phones masked unless `support.unmask`.
- **Tests.** Support response masks agent phones. Owner response does not, and does not include `accessTokenEnc`.
- **Acceptance.** A connected workspace shows `tokenHealth` with the same word the list uses.
- **Size.** M
- **Depends on.** AP-16
- **Risk.** Low.

### AP-18. Workspace detail, content

- **Scope.** Listings summary, knowledge sources, persona, flags.
- **Files.** `workspace-detail.ts`, the detail page.
- **API.** Same GET.
- **Migration.** None.
- **UI.** Four sections. Knowledge shows status and error, not chunk text.
- **Tests.** A source in `error` appears. Chunk text is absent from the JSON snapshot.
- **Acceptance.** Feed status `error` shows `listingFeedError`.
- **Size.** M
- **Depends on.** AP-16
- **Risk.** Loading every `KnowledgeChunk` by accident through an include. The query selects sources only.

### AP-19. Workspace detail, history

- **Scope.** Consent counts, weekly report, cost sums, audit timeline.
- **Files.** `workspace-detail.ts`, the detail page.
- **API.** Same GET.
- **Migration.** None.
- **UI.** Four sections.
- **Tests.** Consent block is counts, not phones. Timeline is the last 50 audit rows for that workspace id.
- **Acceptance.** A `billing.refund` row for this workspace appears on the timeline.
- **Size.** M
- **Depends on.** AP-16
- **Risk.** `weeklyReport` loads every conversation. Call it only when the section is expanded via `?sections=reports`, not on the default GET. Default GET omits the full report and returns the latest week id only.

### AP-20. Suspend, trial, plan, credit

- **Scope.** The four write actions and `AdminCredit`.
- **Files.** `schema.prisma`, `apps/api/src/admin/workspace-actions.ts`, detail page forms.
- **API.** `POST /v1/admin/workspaces/:id/suspend`, `/resume`, `/trial`, `/plan`, `/credits`.
- **Migration.** Additive `AdminCredit`. **NEW** `Workspace.deletedAt` waits for AP-22.
- **UI.** Confirm dialogs. Plan change copy says Paddle is not updated.
- **Tests.** Suspend leaves `shadowMode` untouched. Resume clears only `shadowForced`. Trial extend rejects `active`. Plan sets `llmMonthlyCapUsd` from `planLimits`. Credit does not call Paddle.
- **Acceptance.** A suspended workspace cannot leave shadow from the brokerage settings toggle (existing `shadowForced` behaviour).
- **Size.** M
- **Depends on.** AP-16
- **Risk.** Changing `plan` without the cap makes a trial workspace inherit a paid cap. Set both in one update.

### AP-21. Onboarding, templates, token reminder

- **Scope.** Reset one onboarding step, template sync, clear `tokenReminderStage`.
- **Files.** `workspace-actions.ts`, detail page.
- **API.** `POST /v1/admin/workspaces/:id/onboarding/reset`, `/templates/sync`, `/token-reminder/reset`.
- **Migration.** None.
- **UI.** Three buttons with confirm.
- **Tests.** Reset removes the step from `completed` and does not delete agents. Reminder reset sets `tokenReminderStage` null. Sync uses the existing service and audits the count.
- **Acceptance.** After a reset, the brokerage wizard opens on that step.
- **Size.** M
- **Depends on.** AP-17
- **Risk.** Template sync calls Meta. The test injects the client. The route is `whatsapp.write`.

### AP-22. Notes, tags, export, delete

- **Scope.** `AdminNote`, `WorkspaceTag`, zip export, `deletedAt`, 14-day anonymise job.
- **Files.** `schema.prisma`, `workspace-actions.ts`, `apps/api/src/admin/workspace-delete.ts`, detail page.
- **API.** `POST /v1/admin/workspaces/:id/notes`, `/tags`, `/export`, `/delete`, `/delete/cancel`.
- **Migration.** Additive models and `Workspace.deletedAt`.
- **UI.** Notes list, tag chips, export button, delete dialog that requires the slug.
- **Tests.** Wrong slug is 400. Cancel inside 14 days clears `deletedAt`. The job anonymises `leadPhone` and does not delete `AuditEvent` or `ConsentEvent`. Login for a member of a `deletedAt` workspace fails.
- **Acceptance.** You can type the slug, see the workspace vanish from the default list, and restore it the same day.
- **Size.** L
- **Depends on.** AP-19, AP-20
- **Risk.** The anonymise job running on a workspace that was restored. It selects `deletedAt` older than 14 days and null-checks again inside the transaction.

## P2. Users

### AP-23. User search

- **Scope.** List and detail. `User.disabledAt`.
- **Files.** `schema.prisma`, `apps/api/src/admin/users.controller.ts`, `apps/admin/src/app/(console)/users/page.tsx`, `[id]/page.tsx`.
- **API.** `GET /v1/admin/users`, `GET /v1/admin/users/:id`.
- **Migration.** Additive `disabledAt`.
- **UI.** Table and a detail with memberships.
- **Tests.** Email search is case-insensitive. Finance is 403. A mismatch between `User.role` and the membership is a field on the JSON, not a crash.
- **Acceptance.** A user in two workspaces shows two memberships.
- **Size.** M
- **Depends on.** AP-02, AP-09
- **Risk.** Low.

### AP-24. User actions

- **Scope.** Verify, reset link, revoke, disable, enable, change membership role.
- **Files.** `users.controller.ts`, `apps/api/src/auth.service.ts` (reuse reset and the last-owner check), detail page.
- **API.** The routes in doc 04.
- **Migration.** None.
- **UI.** Buttons on the detail page.
- **Tests.** Last owner cannot be demoted. Superadmin user cannot be disabled. Disable bumps `sessionVersion`. Reset audit meta has no link.
- **Acceptance.** A disabled user receives 401 on the next desk call.
- **Size.** M
- **Depends on.** AP-23
- **Risk.** Dual-write of `User.role` forgotten, so the desk still shows the old role. The test reads both.

### AP-25. Login history

- **Scope.** `LoginEvent` from brokerage login and admin login. Limit readout.
- **Files.** `schema.prisma`, `apps/api/src/desk.service.ts` (`loginUser`), `admin-session.ts`, users controller.
- **API.** `GET /v1/admin/users/:id/logins`, `GET /v1/admin/users/:id/limits`.
- **Migration.** Additive.
- **UI.** Two tables on the user detail.
- **Tests.** A failed login writes `success: false` and no password. The limiter keys are unchanged (`login:email:` still increments).
- **Acceptance.** After a bad password you see the failure on the user, if the email matches a user. Unknown emails still write a `LoginEvent` with null `userId`.
- **Size.** S
- **Depends on.** AP-23
- **Risk.** Writing the event inside the transaction that also verifies the password could change timing. Write it after the response decision, and swallow a log failure so login still returns.

### AP-26. Invites list

- **Scope.** List `AuthToken` invite, reset, and verify. Revoke by setting `usedAt`.
- **Files.** `apps/api/src/admin/invites.controller.ts`, `apps/admin/src/app/(console)/users/invites/page.tsx`.
- **API.** `GET /v1/admin/invites`, `POST /v1/admin/invites/:id/revoke`.
- **Migration.** None.
- **UI.** Table. No token hash, no impersonate rows.
- **Tests.** Kind `impersonate` is absent. Revoke makes accept fail.
- **Acceptance.** An unused invite disappears from “open” after revoke and remains as a used row.
- **Size.** S
- **Depends on.** AP-23
- **Risk.** Low.

## P3. Support

### AP-27. Cross-workspace search and masking

- **Scope.** Conversation search. `PiiAccessLog` on detail is AP-28; this task masks the list.
- **Files.** `schema.prisma` index only, `apps/api/src/admin/support.controller.ts`, `apps/admin/src/app/(console)/support/page.tsx`, command palette fetch.
- **API.** `GET /v1/admin/support/conversations`.
- **Migration.** Additive indexes `Conversation (leadPhone)`, `Conversation (updatedAt)`.
- **UI.** Search box and table. Palette queries this endpoint when the string looks like a phone or an id.
- **Tests.** `apps/api/test/admin-pii.test.ts`. Support JSON phones end with the last 4 and contain `•`. Exact phone does not return a prefix match. Finance is 403. Empty `q` returns at most 50.
- **Acceptance.** You can find a lead by phone from an owner login and see the full number on the list.
- **Size.** M
- **Depends on.** AP-02, AP-09
- **Risk.** `contains` on `leadPhone` would leak neighbours. The phone branch is equality on the normalised value.

### AP-28. Conversation viewer

- **Scope.** Message thread, cost rows, decision meta, reason prompt, `PiiAccessLog`.
- **Files.** `schema.prisma` (`PiiAccessLog`), support controller, `apps/admin/src/app/(console)/support/[id]/page.tsx`.
- **API.** `GET /v1/admin/support/conversations/:id?reason=`.
- **Migration.** Additive `PiiAccessLog`.
- **UI.** Thread, meta disclosure, cost table. Reason field required for `support.unmask` on this page.
- **Tests.** Owner open writes one `PiiAccessLog` and the reason is stored. Missing reason is 400 for an unmask caller. Message bodies are not in the audit table. 200-message cap.
- **Acceptance.** A thread with a failed outbound shows the status. Meta is the stored JSON or the explicit empty state.
- **Size.** L
- **Depends on.** AP-27
- **Risk.** Rendering `meta` that contains a token. The viewer prints it. The send path must not put tokens in `meta`. Add a test that a fixture meta key `accessToken` is stripped before the response, using the same deny idea as `safeAuditMeta`.

### AP-29. Retry, window, opt-out

- **Scope.** Retry one failed message. Show `serviceWindowIsOpen` and the latest consent.
- **Files.** support controller, `desk.service.ts` (a package-visible retry that reuses `deliver`), viewer page.
- **API.** `POST /v1/admin/support/messages/:id/retry`.
- **Migration.** None.
- **UI.** Window badge, consent badge, retry button.
- **Tests.** Closed window is 409. `kill.sends` is 409 `sends_paused`. A `sent` message is 409. Audit action `message.retry` has no body.
- **Acceptance.** A `not_sent` message inside the window is handed to `deliver` once.
- **Size.** M
- **Depends on.** AP-11, AP-28
- **Risk.** Retry creating a second `Message`. The call resends the existing row. The test counts messages before and after.

## P4. WhatsApp

### AP-30. Number inventory

- **Scope.** List connections. Store quality, limit tier, and subscription on refresh.
- **Files.** `schema.prisma`, `apps/api/src/admin/whatsapp-admin.controller.ts`, the token-health tick if that is where Graph fields are read, `apps/admin/src/app/(console)/whatsapp/page.tsx`.
- **API.** `GET /v1/admin/whatsapp/numbers`, `POST /v1/admin/whatsapp/numbers/:id/refresh`.
- **Migration.** Additive nullable columns on `WhatsAppConnection`.
- **UI.** Table. Display numbers masked for support.
- **Tests.** Refresh with an injected Graph payload sets `qualityRating` and does not return `accessTokenEnc`.
- **Acceptance.** An expired token shows the same `tokenHealth` word as the workspace list.
- **Size.** M
- **Depends on.** AP-09
- **Risk.** The Graph field names move. Store the raw string and show it. Do not map unknown values to “green”.

### AP-31. Template library

- **Scope.** Cross-workspace template table. Sync and submit for one workspace.
- **Files.** whatsapp admin controller, `apps/admin/src/app/(console)/whatsapp/templates/page.tsx`, existing template service.
- **API.** `GET /v1/admin/whatsapp/templates`, `POST .../workspaces/:id/templates/sync`, `POST .../templates/submit`.
- **Migration.** None.
- **UI.** Table and two buttons on a workspace filter.
- **Tests.** Submit records per-template errors. Audit count matches the rows returned.
- **Acceptance.** A template in `error` shows the error string from the column.
- **Size.** M
- **Depends on.** AP-30
- **Risk.** Submit-all across every workspace. The route takes one workspace id. There is no unscoped submit.

### AP-32. Webhook inbox in the new shell

- **Scope.** Filters, payload disclosure with PII log, retry, Paddle label. Replaces the need to use `/webhooks` day to day. The old page stays until AP-54.
- **Files.** `apps/api/src/admin/webhooks.controller.ts`, `apps/admin/src/app/(console)/whatsapp/webhooks/page.tsx`.
- **API.** `GET /v1/admin/webhooks`, `POST /v1/admin/webhooks/:id/retry`.
- **Migration.** Additive index `(provider, status, receivedAt)` if `EXPLAIN` on the filter needs it. Add it in this migration either way; it is small.
- **UI.** Shared table. Default filter is unresolved.
- **Tests.** `done` retry is 409 and does not enqueue. Default list excludes `done`. Opening payload writes `PiiAccessLog`. The list without payload does not.
- **Acceptance.** A dead WhatsApp row and a dead Paddle row are both visible and labelled.
- **Size.** M
- **Depends on.** AP-02, AP-09
- **Risk.** Retrying Paddle applies the event again. That is the existing worker. The UI copy must say replay. The duplicate-id test in the Paddle suite remains the safety net.

## P5. AI

### AP-33. Model config

- **Scope.** Workspace override columns. `PlatformSetting` provider default. Effective provider on the page.
- **Files.** `schema.prisma`, `apps/api/src/llm.ts`, `apps/api/src/admin/ai.controller.ts`, `apps/admin/src/app/(console)/ai/page.tsx`.
- **API.** `GET /v1/admin/ai`, `PUT /v1/admin/ai/workspaces/:id`, `PUT /v1/admin/ai/defaults`.
- **Migration.** Additive `llmProvider`, `llmReplyModel`.
- **UI.** Global card and a workspace picker.
- **Tests.** Gemini override without disclosure is 409. `kill.llm` forces `off`. Unknown model string is 400.
- **Acceptance.** A workspace set to `off` does not call a provider. FAQ match still answers.
- **Size.** M
- **Depends on.** AP-09, AP-11
- **Risk.** Reading `PlatformSetting` on every token adds a query. One lookup per reply is acceptable. Do not cache it for the process lifetime.

### AP-34. Prompts, guardrail list, FAQ

- **Scope.** `PromptVersion`, persona save, read-only guard names, FAQ editor.
- **Files.** `schema.prisma`, `packages/core/src/guardrails.ts` (export the name list), ai controller, AI page.
- **API.** `GET` and `POST /v1/admin/ai/prompts`, `PUT /v1/admin/ai/workspaces/:id/faqs`.
- **Migration.** Additive `PromptVersion`.
- **UI.** Version list, restore, FAQ JSON editor with the existing validator’s errors.
- **Tests.** Restore inserts a new row. Guard name list matches the classifier cases (a test that fails if a branch is added without a name). Audit meta has no prompt body.
- **Acceptance.** You can restore yesterday’s tone and see both versions.
- **Size.** M
- **Depends on.** AP-33
- **Risk.** FAQ editor bypasses `updateSettings` and skips the disclosure check. Call the same validator.

### AP-35. Evals and reply flags

- **Scope.** `EvalRun` nightly. `ReplyFlag` and the review queue.
- **Files.** `schema.prisma`, `apps/api/src/admin/eval-run.ts`, `packages/core` exports if the fixtures are not already importable, `apps/admin/src/app/(console)/ai/review/page.tsx`, conversation viewer buttons.
- **API.** `GET /v1/admin/ai/evals`, `POST /v1/admin/ai/flags`.
- **Migration.** Additive.
- **UI.** Eval table. Thumbs on the viewer. Review queue of downs.
- **Tests.** The job does not read `OPENAI_API_KEY`. A second flag by the same author updates the rating (unique key). Note is capped at 500.
- **Acceptance.** A failing fixture run shows `failed > 0` and the overview alert can read the latest row (wire the alert in this PR if AP-14 is in).
- **Size.** M
- **Depends on.** AP-28, AP-34
- **Risk.** Importing the eval set pulls a network helper. The test asserts no `fetch` (spy) during the run.

### AP-36. Cost, caps, Gemini fallback

- **Scope.** Month cost table. Cap edit. `llm.fallback` setting.
- **Files.** ai controller, `apps/api/src/llm.ts` or `gemini.ts` where the fallback model is chosen, AI page.
- **API.** `GET /v1/admin/ai/costs`, `PUT /v1/admin/ai/workspaces/:id/cap`, fallback via `PUT /v1/admin/flags` or the defaults route.
- **Migration.** None if `PlatformSetting` exists.
- **UI.** Cost table, cap field, fallback switch.
- **Tests.** October’s sum excludes a September `CostEvent`. Cap above 1000 is 400. Fallback off does not call the fallback model (injected client).
- **Acceptance.** The page shows spend next to `llmMonthlyCapUsd` for a workspace over the cap.
- **Size.** M
- **Depends on.** AP-33
- **Risk.** Low.

### AP-37. Ingest queue

- **Scope.** List stuck sources. Reprocess enqueues `knowledge-ingest`.
- **Files.** ai controller, `apps/admin/src/app/(console)/ai/ingest/page.tsx`, existing enqueue helper in `knowledge-ingest.ts`.
- **API.** `GET /v1/admin/ai/ingest`, `POST /v1/admin/ai/ingest/:id/reprocess`.
- **Migration.** None.
- **UI.** Table of queued, syncing, and error.
- **Tests.** Reprocess sets `queued` and calls enqueue once. It does not call the embedder in the request.
- **Acceptance.** An `error` source returns to `queued` after the button.
- **Size.** S
- **Depends on.** AP-09
- **Risk.** Low.

## P6. Billing

### AP-38. Subscriptions and transactions

- **Scope.** Billing workspace list. `BillingTransaction` projected from the Paddle worker. The worker also writes `AuditEvent` `billing.activated` and `billing.canceled` when status flips, so the overview conversion footnote in doc 02 can use those rows.
- **Files.** `schema.prisma`, `apps/api/src/paddle-webhook.ts`, `apps/api/src/admin/billing-admin.controller.ts`, `apps/admin/src/app/(console)/billing/page.tsx`.
- **API.** `GET /v1/admin/billing/workspaces`, `GET /v1/admin/billing/transactions`.
- **Migration.** Additive `BillingTransaction`.
- **UI.** Two tables. Unmapped price id is a badge.
- **Tests.** A fixture `transaction.completed` inserts one row. A duplicate event id does not insert a second. Unknown price id serialises amount as null, not 0.
- **Acceptance.** An active Growth workspace shows 406 USD and 1,490 AED from `planPrice`.
- **Size.** L
- **Depends on.** AP-09
- **Risk.** Projecting a transaction onto the wrong workspace. Match `PaddleCheckout` and `paddleSubscriptionId` the same way the webhook already finds the workspace. If that match fails, store `workspaceId` null and show it as unmatched.

### AP-39. Guarantee refunds in the new shell

- **Scope.** Move the refund UI. Same service.
- **Files.** `apps/admin/src/app/(console)/billing/refunds/page.tsx`, billing admin controller calling `guaranteeReport` and `recordGuaranteeRefund`.
- **API.** `GET /v1/admin/billing/guarantee`, `GET` and `POST /v1/admin/billing/refunds`.
- **Migration.** None.
- **UI.** The same fields as `apps/admin/src/components/guarantee-refunds.tsx`.
- **Tests.** Existing refund parser tests still pass. Non-finance is 403. Adjustment id must start with `adj_`.
- **Acceptance.** You can record an adjustment from the new page and see `billing.refund` on the workspace timeline.
- **Size.** M
- **Depends on.** AP-38
- **Risk.** Low. Do not reimplement the median.

### AP-40. Dunning and founding

- **Scope.** Read-only past-due list. Founding table and spots left.
- **Files.** billing admin controller, `apps/admin/src/app/(console)/billing/founding/page.tsx`.
- **API.** `GET /v1/admin/billing/dunning`, `GET /v1/admin/billing/founding`.
- **Migration.** None.
- **UI.** Two tables. Spots left from `foundingSpotsLeft`.
- **Tests.** Day-4 `past_due` is listed with shadow forced when the column is set. The 10-spot cap is not editable through these routes (no POST).
- **Acceptance.** The number matches a direct count of `FoundingSpot` passed through `foundingSpotsLeft`.
- **Size.** M
- **Depends on.** AP-38
- **Risk.** A hand-written `10 - count` that drifts from the helper. Import the helper.

### AP-41. Overage, catalog, reconcile

- **Scope.** Charge retry, catalog from code and env presence, owner reconcile that does not write workspaces.
- **Files.** billing admin controller, `apps/api/src/billing.ts`, `apps/admin/src/app/(console)/billing/catalog/page.tsx`.
- **API.** `POST /v1/admin/billing/charges/:id/retry`, `GET /v1/admin/billing/catalog`, `POST /v1/admin/billing/reconcile`.
- **Migration.** None.
- **UI.** Charge table, catalog, reconcile button for owner.
- **Tests.** Retry does not insert a second `BillingCharge`. Catalog JSON does not include a full price id for a finance caller (last 4 only). Reconcile with an injected Paddle client returns mismatches and the workspace row is unchanged.
- **Acceptance.** A failed overage can be retried from the page. The Paddle key is not in the admin bundle.
- **Size.** M
- **Depends on.** AP-32, AP-38
- **Risk.** Reconcile writing “corrections”. The test that the workspace is unchanged is a merge blocker.

## P7. Sales, site, and mail

### AP-42. Demo desk in the new shell

- **Scope.** Sales page over the existing desk queries. Audit on status and notes.
- **Files.** `apps/api/src/admin-demo.controller.ts` or a new `admin-sales.controller.ts` that shares `parseUpdateBody`, `apps/admin/src/app/(console)/sales/page.tsx`.
- **API.** `GET` and `PATCH /v1/admin/demo-requests`. Old `/v1/admin/demo-desk` stays.
- **Migration.** None.
- **UI.** Shared table, status control, notes. UTM keys shown.
- **Tests.** Invalid status is 400. Audit `sales.status` fires. `readonly` sees a masked WhatsApp. The old desk route still updates a row.
- **Acceptance.** A new demo request from the site appears on the new page.
- **Size.** M
- **Depends on.** AP-02, AP-09
- **Risk.** Two writers drifting. Both routes call `updateData` in `admin-demo.ts`.

### AP-43. Follow-ups and the founding chip

- **Scope.** `SalesTask` and the trial/booked list. Founding spots chip shared with billing.
- **Files.** `schema.prisma`, sales controller, `apps/admin/src/app/(console)/sales/follow-ups/page.tsx`.
- **API.** `GET /v1/admin/sales/follow-ups`, `POST /v1/admin/sales/tasks`, `POST /v1/admin/sales/tasks/:id/done`.
- **Migration.** Additive `SalesTask`.
- **UI.** List and a small form.
- **Tests.** Trial ending in 6 days is included. Trial ending in 8 days is not. Done sets `doneAt`.
- **Acceptance.** Completing a task removes it from the open list.
- **Size.** S
- **Depends on.** AP-42
- **Risk.** Low.

### AP-44. Site links, sitemap, IndexNow

- **Scope.** The three blocks in doc 09. Move the IndexNow key to env.
- **Files.** `apps/site/scripts/indexnow.mjs`, `apps/api/src/admin/site.controller.ts`, `apps/admin/src/app/(console)/site/page.tsx`.
- **API.** `GET /v1/admin/site/sitemap`, `POST /v1/admin/site/indexnow`.
- **Migration.** None.
- **UI.** Link list, sitemap status, IndexNow button.
- **Tests.** Sitemap parser on a fixture XML counts URLs. A 500 from the fetch becomes `down` without throwing. Audit meta has no key. The script reads `INDEXNOW_KEY`.
- **Acceptance.** The pricing URL is reported present on a fixture that contains it.
- **Size.** S
- **Depends on.** AP-09
- **Risk.** Triggering IndexNow on every page load. It is a POST button.
- **[WASEEM-ACTION].** Set `INDEXNOW_KEY` on the API. Confirm the demo deployment is unrelated to this key.

### AP-45. Mail log and preview

- **Scope.** `MailLog` list. Render a fixture preview. No send.
- **Files.** `apps/api/src/admin/mail-admin.controller.ts`, `apps/admin/src/app/(console)/comms/page.tsx`, mailer functions if they are not already pure.
- **API.** `GET /v1/admin/mail`, `GET /v1/admin/mail/preview`.
- **Migration.** None.
- **UI.** Table and an iframe preview.
- **Tests.** Preview does not insert `MailLog` and does not call Resend. Locale `ar` returns Arabic subject from the existing copy.
- **Acceptance.** You can preview `trial_3d` in both locales.
- **Size.** M
- **Depends on.** AP-09
- **Risk.** Preview helpers that send when the transport is configured. Pass a transport that throws if called.

### AP-46. Announcements and maintenance

- **Scope.** `Announcement`. Dashboard banner. Maintenance redirect.
- **Files.** `schema.prisma`, `apps/api/src/admin/announce.ts`, `apps/api/src/desk.controller.ts` or a small public-to-session route `GET /v1/announcements`, `apps/web/src/components/shell.tsx`, `apps/web/src/middleware.ts`.
- **API.** `POST /v1/admin/announcements`, `GET /v1/announcements`, `PUT /v1/admin/flags` for `maintenance.dashboard` with `kill.write`.
- **Migration.** Additive `Announcement`.
- **UI.** Comms page form. Brokerage banner. Maintenance page on the dashboard.
- **Tests.** Overlap is 409. Maintenance does not redirect `/health` or the admin origin (admin middleware is untouched). Banner hidden when `endsAt` is past.
- **Acceptance.** You post a banner, see it on the brokerage shell, and you can still open the admin console while maintenance is on.
- **Size.** M
- **Depends on.** AP-11
- **Risk.** Maintenance redirect looping on `/login`. Exclude `/login` and `/health`.

## P8. System, settings, security, cutover

### AP-47. Health and version

- **Scope.** The health grid and the SHA card.
- **Files.** `apps/api/src/admin/system.controller.ts`, `apps/admin/src/app/(console)/system/page.tsx`.
- **API.** `GET /v1/admin/system/health`, `GET /v1/admin/system/version`.
- **Migration.** None.
- **UI.** One card per check.
- **Tests.** A timed-out site check is `down` and the database check still returns. Unset R2 is `skipped`. The response has no secret values.
- **Acceptance.** You can see API up and a missing `GIT_SHA` labelled as not set.
- **Size.** M
- **Depends on.** AP-09
- **Risk.** Health checks that send email or call Graph. The table in doc 10 is the allowed set.

### AP-48. Queues, cron, backups, limits

- **Scope.** Queue depths, job retry via pg-boss, heartbeat, backup attestation, hot rate-limit keys.
- **Files.** `schema.prisma` (`SchedulerHeartbeat`, `BackupAttestation`), system controller, `webhook-jobs.ts` (write the heartbeat from the tick), `apps/admin/src/app/(console)/system/queues/page.tsx`.
- **API.** The routes in doc 10.
- **Migration.** Additive.
- **UI.** Queue table, attest form, limits table.
- **Tests.** Job retry does not run a raw SQL update (mock the boss and assert the method). `?raw=1` writes `PiiAccessLog`. Heartbeat updates one row.
- **Acceptance.** A tick moves `beatAt`. An attestation older than 90 days is flagged by a pure function the overview can call.
- **Size.** M
- **Depends on.** AP-47
- **Risk.** Someone “fixes” a stuck job with SQL. The only write path is the pg-boss client. Say so in the PR.

### AP-49. Masked env viewer

- **Scope.** Allowlisted env names, secrets reduced to set/unset.
- **Files.** `apps/api/src/admin/env-view.ts`, system page section.
- **API.** `GET /v1/admin/system/env`.
- **Migration.** None.
- **UI.** Table of names.
- **Tests.** Process env with `ADMIN_API_KEY=supersecretvalue` produces JSON that does not contain `supersecretvalue`. `DATABASE_URL` is set/unset only. A name not on the allowlist is absent.
- **Acceptance.** Owner sees price-id last 4. Ops does not.
- **Size.** S
- **Depends on.** AP-47
- **Risk.** A future “helpful” dump of `process.env`. The allowlist is the whole response. Review any addition to the list.

### AP-50. Global defaults

- **Scope.** The `PlatformSetting` keys in doc 11, wired into `createWorkspace`, trial start, disclosure, and opt-out.
- **Files.** `apps/api/src/admin/settings.controller.ts`, `desk.service.ts` (`createWorkspace`), `billing.ts` trial start, `opt-out.ts` (extra keywords argument), `apps/admin/src/app/(console)/settings/page.tsx`.
- **API.** `GET` and `PUT /v1/admin/settings`.
- **Migration.** None beyond `PlatformSetting` from AP-11.
- **UI.** Form. Plans and prices displayed from `PLAN_LIMITS` and `PLAN_PRICES`, read-only.
- **Tests.** Disclosure without the AI phrase is 400. New workspace copies `sla.minutes` when set, and existing workspaces keep their column. Built-in STOP still opts out when extra keywords are saved. `trial.founding_days` does not change `TRIAL_DAYS` for a non-founding workspace.
- **Acceptance.** You set the standard trial to 14 and the founding trial to 30 explicitly, even though those are already the code defaults, and a new trial uses the setting.
- **Size.** M
- **Depends on.** AP-11
- **Risk.** Applying quiet hours to every existing workspace. The copy on the page and the test say new rows only.

### AP-51. Signup controls

- **Scope.** `signup.open`, captcha, allowlist, denylist, honoured by `signupOpen` and `SignupAbuse`.
- **Files.** `apps/api/src/signup-availability.ts`, `apps/api/src/signup-abuse.ts`, settings page section.
- **API.** The same settings PUT.
- **Migration.** None.
- **UI.** The four controls.
- **Tests.** `signup.open=off` makes `readSignupStatus` return `open: false` even when mail and Turnstile are set. `on` without Turnstile in production stays closed. Allowlist rejects another domain and does not reveal which rule fired beyond the existing generic signup response.
- **Acceptance.** The public signup-status endpoint and `POST /v1/auth/signup` agree.
- **Size.** M
- **Depends on.** AP-50
- **Risk.** Closing signup by accident. The UI confirms. Production captcha cannot be skipped.

### AP-52. Reports

- **Scope.** Cohort, funnel, channel, weekly preview and resend, leak table.
- **Files.** `schema.prisma` (`ReportSend`), `apps/api/src/admin/reports-admin.controller.ts`, `apps/admin/src/app/(console)/reports/page.tsx`.
- **API.** `GET /v1/admin/reports/cohort`, `/funnel`, `/channels`, `/leak`, `/weekly`, `POST /v1/admin/reports/weekly/send`.
- **Migration.** Additive `ReportSend`. `leaked` already on `WorkspaceDay` from AP-13.
- **UI.** Five blocks.
- **Tests.** Two sends inside an hour: one mail call, second 409. Leak table excludes workspaces under 5 leads. Finance can read the funnel and cannot read the leak route.
- **Acceptance.** Weekly preview for a known week matches `weeklyReport` for that workspace.
- **Size.** M
- **Depends on.** AP-13
- **Risk.** The preview and the brokerage report diverging. Call `DeskService.weeklyReport`. Do not rewrite it.

### AP-53. Security and compliance

- **Scope.** Session list, data requests, DPA list, retention runner, PII log viewer, IP allowlist.
- **Files.** `schema.prisma` (`DataRequest`, `RetentionRun`), `apps/api/src/admin/security.controller.ts`, `apps/admin/src/app/(console)/security/page.tsx`, admin guard for the allowlist check.
- **API.** The routes in doc 11.
- **Migration.** Additive.
- **UI.** The six blocks.
- **Tests.** Retention skips a recent conversation and skips `ConsentEvent`. Allowlist save without the caller’s IP is 400. Revoke of the current sid is 400. A delete request does not set `deletedAt` by itself.
- **Acceptance.** You can open the PII log and see the conversation opens from AP-28. You can run retention in a test database and see the anonymised count.
- **Size.** L
- **Depends on.** AP-10, AP-22, AP-28
- **Risk.** Retention deleting too much. The first runner anonymises conversation fields only. The test that consent and audit counts stay equal before and after is a merge blocker.

### AP-54. Cutover and env cleanup

- **Scope.** Old pages redirect. `DEMO_*` client code removed. Console key paths 404. Deploy doc updated.
- **Files.** `apps/admin/src/app/page.tsx` and the old section pages, `apps/admin/src/lib/api.ts`, `apps/admin/src/lib/env.ts`, `apps/api/src/desk.guard.ts`, `docs/admin-deploy.md`.
- **API.** `/v1/admin/console/*` and `/v1/admin/demo-desk` return 404. New paths remain.
- **Migration.** None.
- **UI.** `/` redirects to the console overview. Bookmarks to `/workspaces`, `/webhooks`, and `/refunds` redirect.
- **Tests.** `apps/admin/tests/api.test.ts` updated off the dual-origin helpers. A grep test that `apps/admin/src` does not read `DEMO_API_URL`, `DEMO_ADMIN_API_KEY`, or `PRODUCT_ADMIN_API_KEY`. Admin key guard is not applied to `GET /v1/admin/me`.
- **Acceptance.** The four old jobs (demo desk, workspaces, webhooks, refunds) are done on the new pages. The browser still has no API key. `docs/admin-deploy.md` lists the env that is left.
- **Size.** M
- **Depends on.** AP-08, AP-15, AP-32, AP-39, AP-42
- **Risk.** Deleting the demo origin before the product database has the sales rows. The PR description includes the count of `DemoRequest` rows you compared.
- **[WASEEM-ACTION].** Confirm the `demo-v1` deployment is stopped. Copy any missing `DemoRequest` rows. Remove the retired env vars in Coolify after this deploy, not before.

## Timeline

Hour totals, using the sizes above:

| Milestone | Tasks | Hours |
|---|---|---|
| P0 Foundations | AP-01–AP-12 | 220 |
| P1 Overview and workspaces | AP-13–AP-22 | 184 |
| P2 Users | AP-23–AP-26 | 48 |
| P3 Support | AP-27–AP-29 | 60 |
| P4 WhatsApp | AP-30–AP-32 | 48 |
| P5 AI | AP-33–AP-37 | 72 |
| P6 Billing | AP-38–AP-41 | 76 |
| P7 Sales, site, mail | AP-42–AP-46 | 64 |
| P8 System, settings, security, cutover | AP-47–AP-54 | 132 |
| Full track | AP-01–AP-54 | 904 |

Recount by size:

- L (28h): AP-01, AP-06, AP-08, AP-13, AP-22, AP-28, AP-38, AP-53. Eight tasks, 224 hours.
- M (16h): 39 tasks, 624 hours.
- S (8h): AP-05, AP-25, AP-26, AP-37, AP-43, AP-44, AP-49. Seven tasks, 56 hours.

224 + 624 + 56 = 904. Total about **904 hours**. At 30 hours a week that is about 30 weeks. At 35 hours a week it is about **26 weeks**. At 40 hours a week it is about 23 weeks. That assumes almost no interrupt from a live brokerage. A week spent on a pilot is a week this track does not move.

P2 through P7 overlap in calendar time if more than one person builds them. The hour total does not shrink when they overlap. It is still 904 hours of work.

### First usable console

This replaces the four pages you have, with a real admin login, and it does not include the rollup charts, AI ops, or the compliance runner.

| Task | Hours |
|---|---|
| AP-01 Shell | 28 |
| AP-02 Tables | 16 |
| AP-06 Admin users | 28 |
| AP-07 TOTP | 16 |
| AP-08 Session | 28 |
| AP-09 RBAC | 16 |
| AP-10 Audit list | 16 |
| AP-12 View-as | 16 |
| AP-15 Workspace list | 16 |
| AP-16 Detail, identity | 16 |
| AP-17 Detail, WhatsApp and people | 16 |
| AP-32 Webhook inbox | 16 |
| AP-39 Guarantee refunds | 16 |
| AP-42 Demo desk | 16 |
| **Total** | **260** |

About **7 to 8 weeks** at 35 hours a week. AP-11 (kill switches) is the next PR after this cut, before you rely on the console during an incident. AP-54 waits until these pages are the ones you actually use.

### If you start the week of 13 Oct 2026

At 35 hours a week, only on this track, for the usable console. The rest of the phases follow that cut. They are not squeezed into the same weeks.

| Week of | What finishes |
|---|---|
| 13 Oct | AP-01 |
| 20 Oct | AP-02, AP-06 in progress |
| 27 Oct | AP-06, AP-07 |
| 3 Nov | AP-08 |
| 10 Nov | AP-09, AP-10 |
| 17 Nov | AP-12, AP-15 |
| 24 Nov | AP-16, AP-17 |
| 1 Dec | AP-32, AP-39, AP-42. **The old desk can be retired after a week of using these pages, which is AP-54.** |

Pull AP-11 forward of AP-16 if you need the kill switches during November. Slip AP-17 before AP-32 only if a webhook incident is the louder problem.

## Risks

| Risk | What you do |
|---|---|
| A shared `ADMIN_API_KEY` ends up in a client component | AP-08 and AP-54 grep tests. The browser talks only to the admin origin. |
| `viewOnly` missed on a POST | The product guard rejects non-GET, with an exit exception. Do not denylist paths. |
| Rollup scans every conversation | AP-13 filters the Dubai day. AP-14 refuses to fall back to `DeskService.metrics` for all workspaces. |
| Support sees full phones | AP-27 test on the JSON. Unmask writes `PiiAccessLog`. |
| Workspace delete removes consent or audit | AP-22 and AP-53 tests compare counts. |
| Paddle replay double-charges | Existing `dedupeKey` idempotency. The UI says replay. AP-41 reconcile does not write. |
| Kill switch cached at boot | Read the flag row inside `deliver` and the provider pick. |
| Signup closed by a bad settings write | AP-51 confirm step, and production Turnstile cannot be turned off. |
| IP allowlist locks you out | The save refuses a list that excludes the caller. Empty list means Access only. |
| Demo env removed while the demo database still has sales rows | AP-54 is blocked on your row-count check. |
| Two people start P5 and P6 against an unstable guard | P0 merges first. Later phases import `@AdminPerm` rather than copying the role check. |
| Scope from the self-serve track (write impersonation, admin key as the steady state) | This folder wins on read-only view-as and on admin sessions. Self-serve still owns brokerage signup, onboarding, and Paddle charges. |

## Definition of done, mapped to tasks

| Ready-to-run item | Task |
|---|---|
| Access plus password plus TOTP | AP-06, AP-07, AP-08 |
| Roles enforced on the API | AP-09 |
| Tables, saved views, CSV cap | AP-02, AP-03 |
| Overview from rollups | AP-13, AP-14 |
| Workspace detail and the operator actions | AP-15–AP-22 |
| Read-only view-as | AP-12 |
| Audit list and kill switches | AP-10, AP-11 |
| Users, lockout, invites | AP-23–AP-26 |
| Masked support search and retry | AP-27–AP-29 |
| Numbers, templates, webhooks | AP-30–AP-32 |
| Models, prompts, cost, evals, ingest | AP-33–AP-37 |
| Paddle ledger, refunds, founding, reconcile | AP-38–AP-41 |
| Demo desk, follow-ups, IndexNow | AP-42–AP-44 |
| Mail, banner, maintenance | AP-45, AP-46 |
| Health, queues, masked env | AP-47–AP-49 |
| Global defaults and signup controls | AP-50, AP-51 |
| Reports | AP-52 |
| Compliance and allowlist | AP-53 |
| Old pages and `DEMO_*` admin env gone | AP-54 |
