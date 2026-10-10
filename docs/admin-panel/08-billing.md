# 08. Billing and Paddle

Paddle is the merchant of record. The product already stores the subscription pointer on `Workspace` (`paddleCustomerId`, `paddleSubscriptionId`, `paddlePriceId`, `billingStatus`, `paidUntil`, `pastDueSince`, `founding`, `priceLockedUntil`) and applies webhooks in `apps/api/src/billing.ts` and `apps/api/src/paddle-webhook.ts`. Charges you originate are `BillingCharge` (overage, unique per workspace, kind, and month). Checkouts you opened are `PaddleCheckout`. The first ten paying brokerages are `FoundingSpot` (number 1 to 10). Prices are `PLAN_PRICES` and `paddleConfig()`.

The guarantee screen already exists: `GET /v1/admin/console/guarantee`, `GET` and `POST /v1/admin/console/refunds`, UI in `apps/admin/src/app/refunds/page.tsx`. The refund itself is still a click in Paddle. The app records the adjustment id. Keep that rule.

There is no local invoice or transaction table. Webhook payloads sit on `WebhookEvent` with `provider = paddle`. This track projects the rows you need to answer a billing question without opening Paddle for every lookup. Paddle stays the source of truth when the projection and a live pull disagree.

## Customers and subscriptions

Route: `/(console)/billing`. `GET /v1/admin/billing/workspaces`.

One row per workspace that has a plan or a Paddle id. Columns: brand, plan, status, price id, the USD and AED pair from `planPrice` when `planForPrice` matches, interval, `paidUntil`, `pastDueSince`, founding number, `priceLockedUntil`. Unknown price ids render as “unmapped” and are an overview alert.

`GET /v1/admin/billing/workspaces/:id` adds `BillingCharge` rows, `UsageNotice` rows, `PaddleCheckout` ids, and `AdminCredit` rows from the workspace task.

You do not cancel a subscription from this UI in v1. Cancellation stays in the Paddle dashboard or the customer portal (`POST /v1/billing/portal` on the brokerage app). A button that deep-links to the Paddle subscription is enough. If you add a cancel API later, it is a new task, not a quiet extra on this one.

## Transactions, invoices, refunds

**NEW** `BillingTransaction`, written by the Paddle webhook worker when it handles `transaction.completed`, `transaction.payment_failed`, and adjustment events. Append-only.

| Column | Notes |
|---|---|
| `id` | Paddle transaction or adjustment id. Primary key. |
| `workspaceId` | Nullable if the event could not be matched. |
| `kind` | `charge`, `refund`, `adjustment` |
| `status` | The Paddle status string. |
| `amountUsd` | |
| `paddleSubscriptionId` | |
| `occurredAt` | |
| `rawEventId` | `WebhookEvent.id`, so you can open the payload. |

No card numbers. The payload stays on `WebhookEvent`. The projection is what the table renders.

Route: `/(console)/billing/transactions`. Filter by workspace, kind, month.

Invoices: Paddle issues them. The row links to the invoice URL when the webhook included one. If it did not, the cell says “In Paddle” and you do not call the Paddle API on page load. A manual “Pull from Paddle” button (`billing.write`) calls the Paddle transaction endpoint for that id and stores the URL. Audit `billing.pull`.

Guarantee refunds move to `/(console)/billing/refunds`. Same fields as today: workspace, month `YYYY-MM`, median minutes or empty if unanswered, adjustment id starting with `adj_`. The helper stays `guaranteeReport`. Recording stays `recordGuaranteeRefund` and audit `billing.refund`. The new page is the new UI over the same service. Do not fork the median maths into the admin app.

`AdminCredit` (from the workspace doc) is listed on the workspace billing section and on this page. It does not create a Paddle adjustment.

## Dunning

The product already forces shadow on day 4 of `past_due` (`PAST_DUE_GRACE_DAYS` is 3) and clears `shadowForced` when the payment recovers, without clearing a user-set `shadowMode`. The page lists workspaces in `past_due` with `pastDueSince`, days elapsed, and whether shadow is forced. Read-only. You do not add a second dunning state machine.

## Founding clients

`FoundingSpot.number` is 1 to 10. `FOUNDING_SPOTS` is 10. `FOUNDING_ENDS_AT` is the end of 31 Dec 2026 Dubai. `foundingSpotsLeft` is the function the site should already be using. The admin counter reads the table count through that function so the page and the wizard cannot disagree.

Route: `/(console)/billing/founding`. Columns: number, workspace, `claimedAt`, `priceLockedUntil`. Lock length is `FOUNDING_LOCK_MONTHS`: 12 on monthly, 24 on annual. The page shows the lock end and whether it has passed. It does not edit the number. A missing spot is not backfilled by hand in v1. If a spot is wrong, you fix it with a SQL change you write down, not a form that can mint an 11th row. The unique constraint on `number` is what stops the 11th.

Trial length for a founding workspace is 30 days. Standard is `TRIAL_DAYS` (14). The setting lives in [11-settings-and-security.md](11-settings-and-security.md). This page only displays which length the workspace received.

## Overage and the catalog

Overage blocks are `BillingCharge` kind `overage`. The page lists pending, charged, and failed. Failed rows are retried by the daily job that already exists. A button `POST /v1/admin/billing/charges/:id/retry` (`billing.write`) runs that one charge again and audits `billing.charge_retry`. It does not create a second row. The unique key `(workspaceId, kind, month)` is the guard.

Catalog: a static table rendered from `PLAN_PRICES`, `planPrice`, and `paddleConfig().prices`. Columns: plan, interval, AED, USD, env var name, whether the env var is set (boolean only). The price id itself is shown to `owner` and masked (`price_…` last 4) for everyone else. Editing a price means changing the env and redeploying. The screen does not write env.

## Webhook log and reconciliation

Paddle events are `WebhookEvent` rows. The WhatsApp inbox already shows them when you filter `provider=paddle`. The billing page embeds that filter so finance does not have to know the provider string. Replay uses the same retry route. Label it as a replay, not a new charge. The worker must stay idempotent on `dedupeKey`. The existing duplicate test is the one that matters. Do not add a second apply path.

Reconciliation, `owner` only: `POST /v1/admin/billing/reconcile` pulls subscription ids from Paddle for workspaces that have `paddleSubscriptionId` and compares status and price id to the columns. The result is a list of mismatches. It does not overwrite the columns. You fix a mismatch by replaying the event or by hand in Paddle. Audit `billing.reconcile` with the mismatch count. The Paddle API key stays on the API. The admin server does not get `PADDLE_API_KEY`.

## Checklist

- [ ] Active workspace with a known price id shows the USD from `planPrice` and the AED beside it.
- [ ] An unknown price id does not get a made-up amount.
- [ ] Guarantee record still rejects an adjustment id that does not start with `adj_`.
- [ ] A second overage retry does not insert a second `BillingCharge`.
- [ ] Reconcile does not update `Workspace`.
- [ ] Finance can open billing and cannot open support conversations.
