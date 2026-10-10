# 02. Overview

The first screen after login. It answers “is the product healthy and is the business moving?” without opening a workspace and without running `DeskService.metrics` across every row.

`DeskService.metrics` loads every conversation for one workspace into memory and then runs `outcomeReport`. That is the right shape for one brokerage’s metrics page. It is the wrong shape for a cross-workspace dashboard on every refresh. The overview reads rollup tables. Live counters that must be fresh (webhook backlog, kill switches) are small indexed queries.

## What you can already compute

| Number | Source today | Use it for |
|---|---|---|
| Leads, leakage, median first reply | `outcomeReport` and `strictMedian` in `packages/core/src/metrics.ts`. Leak window is `LEAK_WINDOW_MS` (72 hours). Slow is 60 minutes. | Per-workspace rollup, not a live scan. |
| SLA | `slaDue` in `packages/core/src/sla.ts`. Workspace default is `Workspace.slaMinutes` (10). | A miss is a lead whose first reply is later than `slaDue`, or who has no reply and the due time has passed. |
| AI spend | `CostEvent.usd`, summed in `metrics` as `spendUsd`. | Roll up by workspace, model, and UTC day. |
| Revenue | `Workspace.plan`, `billingStatus`, `paddlePriceId`. Prices in `PLAN_PRICES`. | MRR from active subscriptions only. |
| Failed sends | `Message.status` in `failed`, `not_sent`, `window_closed` (`DeskService.deliver`). | Count since midnight Dubai. |
| Webhook backlog | `WebhookInbox.list` returns `pending`, `failed`, `dead`. Index `(status, nextAttemptAt)` exists. | Live query, not a rollup. |
| Trials and founding | `billingStatus = trialing`, `FoundingSpot`, `foundingSpotsLeft`. | Live counts. The table is at most 10 rows. |
| Signups | `AnalyticsEvent` name set, and `User.createdAt` where `superadmin` is false. | Funnel steps that already emit events. |

MRR is not stored. There is no invoice table. Paddle is the merchant of record. The rollup derives MRR from workspaces with `billingStatus = active` and a `paddlePriceId` that `planForPrice` recognises. Annual prices count as one tenth of the annual USD, because annual is 10 × monthly in `planPrice`. Unrecognised price ids count as zero and raise an alert, not a guess.

AED on the chart is the display figure from `PLAN_PRICES`. The axis label says the charge is USD. Do not convert at the peg on the fly.

## Rollup tables (**NEW**)

Filled by a pg-boss job on the existing scheduler process. New queue `admin-rollup` in `apps/api/src/webhook-jobs.ts`, cron `5 0 * * *` Asia/Dubai (00:05), plus a manual `POST /v1/admin/rollups/run` for the owner. The job is idempotent for a given day: it deletes that day’s rows and inserts them again inside one transaction.

Not tenant models. The job runs in `withSystemScope`.

### `PlatformDay`

One row per Dubai calendar date.

| Column | Meaning |
|---|---|
| `day` | `Date` (date, not timestamp). Primary key. |
| `mrrUsd` | Sum of active recognised subscriptions, monthly equivalent. |
| `arrUsd` | `mrrUsd * 12`. |
| `trialsStarted` | Workspaces whose `trialEndsAt - trial length` falls on this day. Trial length is 14, or 30 when `founding` is already true. Until a column records the start, use `Workspace.createdAt` for workspaces that are or were `trialing`. |
| `trialsConverted` | First flip to `billingStatus = active` on this day. Read `FoundingSpot.claimedAt` when present, else the audit action `billing.activated` once that action exists. Until then the job counts a workspace whose `paidUntil` was first set today and whose status is `active`. Document the gap in the UI footnote until the audit action lands. |
| `churned` | Flip to `canceled` on this day. Same footnote rule. |
| `activeWorkspaces` | `billingStatus` in `trialing` or `active` at the end of the day. |
| `signups` | `User` rows created that day with `superadmin = false`. |
| `workspacesCreated` | `Workspace.createdAt` that day. |
| `leads` | Conversations with `firstInboundAt` that day, `systemThread` false, `isTest` false. |
| `messagesIn` | Inbound `Message` rows that day. |
| `messagesOut` | Outbound `Message` rows that day, excluding `status = draft`. |
| `medianFirstReplyMs` | `strictMedian` across those leads. Null when there are none. |
| `slaMisses` | Leads that missed `slaDue`. |
| `aiCostUsd` | Sum of `CostEvent.usd` that day. |
| `failedSends` | Messages created that day with status `failed` or `not_sent`. |
| `errorCount` | Left 0 until a log drain exists. The column is there so the chart does not change shape later. |

### `WorkspaceDay`

Primary key `(day, workspaceId)`. The same lead, message, SLA, AI cost, and failed-send columns, plus `conversations` (distinct leads with an inbound that day) and `revenueUsd` (that workspace’s monthly equivalent if it was active that day, else 0). No phone numbers.

Index `(workspaceId, day)`.

Keep 400 days. Older rows are deleted by the same job. This is not brokerage PII. It is counts.

A “today” strip on the overview is not yesterday’s rollup. It runs the same aggregates for the current Dubai day with a `statement_timeout` of 3 seconds. If the query is cancelled, the strip shows the last `PlatformDay` and a “as of {time}” label. It does not fall through to an unbounded scan.

## The page

Route: `/(console)/`. Loader: `GET /v1/admin/overview?from=&to=`. Default range is the last 30 Dubai days.

| Block | Data |
|---|---|
| MRR and ARR | Latest `PlatformDay`. Delta versus 30 days earlier. |
| Trials, conversions, churn | Sum of the range. Conversion rate is `trialsConverted / trialsStarted` when the denominator is not 0. |
| Active workspaces | Latest count, split trialing versus active via a live `groupBy` on `Workspace.billingStatus`. |
| Today | Leads, conversations, messages in and out, median first reply, SLA misses. |
| Margin | `aiCostUsd` against `mrrUsd` for the range. Label it internal. It is not a customer invoice. |
| Failed sends | Today, and a sparkline. |
| Webhook backlog | Live `count` of `WebhookEvent` where status is `pending`, `failed`, or `dead`. |
| Queue health | pg-boss queue names from `webhook-jobs.ts`. Depth is a count of queued jobs per name. If the boss handle is down, the card says down, not zero. |
| Error rate | `errorCount` when it is wired. Until then the card links to the system log page and does not draw a zero line that looks like “no errors”. |
| Signup funnel | Users created, email verified (`emailVerifiedAt`), workspace created, trial started (`billingStatus` not null), paid (`active`). Each step is a count of workspaces or users that reached it in the range. |
| Alerts | Kill switches on, any `tokenStatus` of `expired` or `invalid` from the same `tokenHealth` helper `listWorkspaces` uses, webhook `dead` older than an hour, rollup job last success older than 36 hours, unrecognised `paddlePriceId`. |

Each alert is a link to the screen that can act on it. The overview itself only flips kill switches, and only for `kill.write`.

Charts: MRR, leads, AI cost, failed sends. One series each. No dual axis that mixes USD and counts.

## Acceptance for the screen

- Reloading the page does not `findMany` the `Conversation` table without a `createdAt` or `firstInboundAt` bound.
- Two runs of the rollup for the same day produce the same row.
- A workspace in `past_due` is not in MRR.
- A test conversation (`isTest`) is not in `leads`.
- The support role sees the page and does not see a kill-switch control.

## [WASEEM-ACTION]

- None for the first version. The footnote on conversions stays until billing writes `billing.activated` and `billing.canceled` audit rows (the billing tasks do that).
