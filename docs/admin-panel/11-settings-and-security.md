# 11. Settings and security

Global defaults, signup controls, and the compliance screens. Per-workspace overrides stay on the workspace page. This page is the default a new workspace copies, and the switches that affect every workspace.

## Plans and limits

`PLAN_LIMITS` and `PLAN_PRICES` are code. The settings page displays them and does not write them. A change to a cap is a PR in `packages/core/src/plan-limits.ts` plus a Paddle price when the money changes. The screen exists so you can see the live values without opening the repo, and so a later flag can point at an override.

**NEW** optional overrides in `PlatformSetting`, unset by default:

| Key | Default in code | Effect when set |
|---|---|---|
| `trial.days` | `TRIAL_DAYS` (14) | Standard trial length for the next `POST /v1/billing/trial`. |
| `trial.founding_days` | 30 | Trial length when the workspace is marked founding before the trial starts. |
| `sla.minutes` | 10, which is also the column default on `Workspace` | Default copied into a new workspace. Does not rewrite existing rows. |
| `quiet.start` / `quiet.end` | The business-hours default in `createWorkspace` (09:00–18:00, Asia/Dubai) | Default hours for a new workspace only. |
| `disclosure.en` / `disclosure.ar` | `DEFAULT_DISCLOSURE_EN` and `DEFAULT_DISCLOSURE_AR` | Used when the workspace columns are empty. Must still pass `disclosureIdentifiesAssistant`. |
| `optout.keywords` | The set in `packages/core/src/opt-out.ts` | Extra whole-message keywords. The built-in set cannot be removed. |
| `languages` | `en`, `ar` | The list `createWorkspace` writes. Removing `ar` is refused. |

`settings.write` (owner). Each save is `flag.set` or a dedicated `settings.put` audit with the key and the new value. Disclosure text is short enough to store in meta; if it exceeds 200 characters, store a hash and keep the text only in `PlatformSetting`. `safeAuditMeta` caps values at 200.

Quiet hours are `businessHours` on the workspace, interpreted by `isAfterHours`. There is no separate quiet-hours column. The setting above is the template for new rows. Say that on the page so you do not think you changed every brokerage at once.

## Signup controls

Today `signupOpen` is true outside production, and in production only when Resend and both Turnstile keys are set. There is no “closed for the weekend” switch. `SignupAbuse` reads `SIGNUP_EMAIL_DENY_DOMAINS`.

**NEW** `PlatformSetting` keys:

| Key | Effect |
|---|---|
| `signup.open` | `off` forces `signupOpen` false even when mail and Turnstile are configured. `on` does not open signup if those are missing. Missing key means today’s behaviour. |
| `signup.captcha` | `off` skips Turnstile outside production only. Production ignores `off`. |
| `signup.allowlist` | Comma-separated domains. When non-empty, signup emails must match. Empty means no allowlist. |
| `signup.denylist` | Extra disposable domains, unioned with `SIGNUP_EMAIL_DENY_DOMAINS` and the built-in list in `signup-abuse.ts`. |

The public `GET /v1/public/signup-status` already returns `{ open, bookingUrl }`. It must follow `signup.open`. The dashboard copy `signupClosedBefore` stays the closed state.

Audit `settings.put`. Do not log the full denylist if it is long; log the count of domains added.

## Feature flags

The editor for `FeatureFlag` lives here as well as the kill switches on the overview. List, create, toggle. Workspace scope asks for a workspace id. Unknown keys are allowed for flags and refused for anything starting with `kill.`. Kill keys are edited only through the kill endpoints.

## Reports

Route: `/(console)/reports`.

| Report | Source | Notes |
|---|---|---|
| Cohort retention | `WorkspaceDay` and `Workspace.createdAt` | Week of signup versus later weeks with at least one lead. Needs the rollup. |
| Funnel | The overview funnel, over a chosen range | Same definitions, so the two pages match. |
| Portal source | `AnalyticsEvent` and conversation `channel` | Group by `channel`. Portal names you do not recognise are shown as the raw string. |
| Weekly preview | `DeskService.weeklyReport` for one workspace and `YYYY-Www` | Read-only HTML. |
| Weekly resend | `POST /v1/admin/reports/weekly/send` | Sends to `reportRecipients` using the existing mailer. Does not write `MailLog` (that unique key is for lifecycle kinds). Writes `ReportSend` (**NEW**): workspace, week, actor, createdAt. A second send in the same hour returns 409. Audit `report.send`. |
| Leak | `outcomeReport` across workspaces for the last 7 days, from `WorkspaceDay` once it has `leads` and a leaked count | Add `leaked` to `WorkspaceDay` in the rollup task if it is not already there. Top 20 workspaces by leakage percent, minimum 5 leads. |

Finance sees the funnel and the cohort. Finance does not see the leak table’s brand names tied to lead counts if you decide that is support data. Give finance the cohort and the funnel. Give ops the leak table. The API splits those routes.

## Security and compliance

Route: `/(console)/security`. `audit.read` for the lists. Mutations are `owner` (`system.write` or `workspace.delete` as noted).

| Screen | Data | Action |
|---|---|---|
| Admin access | `AuditEvent` where action starts with `admin.` plus `AdminSession` created in the last 30 days | Read-only. |
| Export and delete requests | **NEW** `DataRequest`: `id`, `workspaceId`, `kind` (`export` or `delete`), `status` (`open`, `done`, `rejected`), `requestedBy`, `note`, `createdAt`, `closedAt` | Creating a delete request does not delete. It links to the workspace delete action, which is still a separate confirm. Closing the request is `compliance.request`. |
| DPA | `Workspace.dpaAcceptedAt`, `dpaVersion`, `termsAcceptedAt`, `termsVersion` | Read-only list of who has not accepted the current version string you set in `PlatformSetting` `legal.dpa_version`. |
| Retention | **NEW** `RetentionRun`: `id`, `startedAt`, `finishedAt`, `conversationsAnonymised`, `error` | `POST /v1/admin/security/retention/run` anonymises conversations whose last message is older than the policy (default 24 months, key `retention.months`) and whose workspace is not in an open dispute (`DataRequest` kind delete status open). Consent rows are not deleted in the first runner. The comment on `ConsentEvent` says a future retention job is the only delete. Leave that delete for a later task with its own review. Audit `compliance.retention`. |
| PII access | `PiiAccessLog` | Filter by actor and day. |
| IP allowlist | `PlatformSetting` `security.ip_allowlist` | Comma-separated IPs or CIDRs. Empty means “Access is the only gate”. When non-empty, the admin API rejects a `CF-Connecting-IP` outside the list with 403, after you have confirmed your own IP is on the list. The save endpoint refuses a list that does not contain the caller’s IP. Audit `settings.put`. |

Admin sessions are listed with ip and user agent. Revoking one is deleting that `AdminSession` row (`POST /v1/admin/security/sessions/:sid/revoke`). You cannot revoke the sid you are using; sign out instead.

## Checklist

- [ ] Setting `signup.open` to `off` makes `GET /v1/public/signup-status` return `open: false` in production fixtures.
- [ ] A disclosure override without “AI” (or the accepted Arabic phrase) is 400.
- [ ] Built-in opt-out keywords still match after the extra list is saved.
- [ ] Retention does not touch a conversation newer than the policy.
- [ ] Retention does not delete `ConsentEvent` or `AuditEvent`.
- [ ] An allowlist that excludes the caller is rejected.
- [ ] Weekly resend twice in an hour returns 409 and sends once.
