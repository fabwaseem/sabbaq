# 05. Billing with Paddle

Paddle is the merchant of record for self-serve plans. Paddle charges the card, handles VAT, and issues the invoice. You are not the seller of record on these transactions. Enterprise and anything that is not a standard plan stay on a manual invoice, outside Paddle.

Approved prices (9 Oct 2026), excluding VAT:

| Plan | AED / month | Who | Numbers | Agents | Lead conversations / month |
|---|---|---|---|---|---|
| Starter | 790 | 1–5 agents | 1 | up to 5 | 300 |
| Growth | 1,490 | 6–20 agents | 1 | up to 20 | 1,000 |
| Scale | 2,990 | 20+ agents, several numbers | up to 3 | no agent cap | 3,000 |
| Enterprise | from 4,990 | Multi-branch | 4+ | custom | custom |

A lead conversation is one unique lead who messages in a calendar month. Overage is AED 50 per extra 100, rounded up to the next 100. Annual billing is pay for 10 months, get 12. Meta’s WhatsApp fees stay on the brokerage’s own Meta account. Do not resell them.

The public copy already matches this in `apps/site/src/lib/plans.ts`. There is no billing code, no Paddle SDK, and no `plan` column.

The older roadmap’s Starter AED 990 / Growth AED 2,990 figures are not the prices to implement.

## AED at Paddle

Paddle Billing’s supported payment currencies do not include AED. For country `AE`, Paddle’s country list uses USD, and tax is inclusive. Confirm again with `GET /currencies` on the day you create products. If AED has appeared, prefer AED prices. Until then, the catalog is USD.

Use the USD amounts already printed on the site so the receipt matches the page, not a fresh division that differs by a dollar:

| Plan | Monthly USD | Annual USD (10 × monthly) |
|---|---|---|
| Starter | 215 | 2,150 |
| Growth | 406 | 4,060 |
| Scale | 814 | 8,140 |

The peg is 3.6725. 790 / 3.6725 is about 215.11, so the site’s “about $215” is a rounded display. Charge 215, not 215.11. Say “about” on the site, which it already does. Overage is 50 / 3.6725 ≈ 13.61 USD per 100 conversations. Charge **$13.61** per block so the AED 50 promise stays close. Do not round overage to $14.

Create prices in Paddle as USD. The overlay will show USD to a UAE buyer. The wizard shows the AED figure next to it (“AED 1,490, charged as $406”). Do not pretend the charge is in dirhams.

## Products

In the Paddle dashboard, one product per plan. Prices:

| Price id you will paste into env | What it is |
|---|---|
| `PADDLE_PRICE_STARTER_MONTH` | Founding Starter monthly |
| `PADDLE_PRICE_STARTER_YEAR` | Founding Starter annual |
| `PADDLE_PRICE_GROWTH_MONTH` | Founding Growth monthly |
| `PADDLE_PRICE_GROWTH_YEAR` | Founding Growth annual |
| `PADDLE_PRICE_SCALE_MONTH` | Founding Scale monthly |
| `PADDLE_PRICE_SCALE_YEAR` | Founding Scale annual |
| `PADDLE_PRICE_OVERAGE` | One-time, $13.61, quantity = number of 100-conversation blocks |

The first public price **is** the founding price. Do not also create a higher “list” price until stage 2 in the pricing note (client 11 and two published case studies). A new price id at that point is how new customers pay more. Existing subscriptions keep their price id, which is the lock.

Enterprise has no price id. The wizard links to the demo form (`DemoRequest`). You invoice it yourself.

No setup-fee product. Standard setup is free.

## Data on `Workspace`

**NEW** columns. All nullable for rows that already exist. Self-serve create sets the trial defaults.

| Column | Values |
|---|---|
| `plan` | `trial`, `starter`, `growth`, `scale`, `enterprise`, or null |
| `billingStatus` | `trialing`, `active`, `past_due`, `paused`, `canceled`, or null |
| `paidUntil` | Period end, or trial end while trialing |
| `trialEndsAt` | Set when the trial starts |
| `paddleCustomerId` | |
| `paddleSubscriptionId` | |
| `paddlePriceId` | The price id they are locked to |
| `founding` | Boolean. True when they took a founding price. |
| `priceLockedUntil` | Founding monthly: subscription start + 12 months. Founding annual: + 24 months. |

Do not store card numbers or Paddle’s raw webhook body on `Workspace`.

`llmMonthlyCapUsd` already exists. Trial sets it to `10`. Paid plans: Starter 25, Growth 60, Scale 150. These are internal cost caps, not a customer-facing allowance. Document them in code next to the plan table, not on the pricing page.

## Trial: no card up front

Recommend a **14-day shadow trial with no Sabbaq card**.

Why this and not “card required, not charged yet”:

- The approved pricing is a free shadow trial. Competitors in that note do not take a setup fee. A card wall before the first draft fights that.
- Shadow mode is already the safe default (`createWorkspace` sets `shadowMode: true`). Nothing is sent until someone approves it.
- The brokerage still has to pass Meta’s own checks (business portfolio, and Meta’s payment method on the WABA). That is a stronger filter than a card you never charge.
- The payment wall sits on “reply without approval”, which is the moment the product is doing the job unattended.

Rules:

- Trial starts when they press “Start shadow trial” on the billing step, not at signup. `trialEndsAt = now + 14 days`, `plan = trial`, `billingStatus = trialing`, `paidUntil = trialEndsAt`.
- Standard trial: 14 days, 5 agents, 1 number, 100 lead conversations. Founding trial: 30 days, no agent cap, 1 number, 100 lead conversations. The conversation cap is soft on a trial: replies continue, there is no overage charge, and the only notices are the desk, admin, and one owner email at 100. `llmMonthlyCapUsd = 10`.
- `shadowMode` cannot be turned off while `billingStatus` is `trialing`.
- At `trialEndsAt`, a pg-boss job sets `billingStatus` to `canceled` if there is no subscription, and forces `shadowMode` true. Drafts still work for 7 more days so they can export. Then the assistant stops drafting as well (a banner tells them to choose a plan). Data is not deleted by this job.
- “Pay now” during the trial opens checkout. On `active` (go-live), the trial caps are replaced by the paid plan’s caps. Unused trial days are not credited.

If trial-to-paid stays under about 30% for four weeks, switch the trial button to a Paddle price that collects a payment method and has a 14-day trial. That is a different price id, not a rewrite, as long as checkout and webhooks already work. Do not build both flows now.

The pricing note also says the trial starts after a demo call. That remains the concierge path (you create the workspace). Self-serve replaces the call with signup plus Embedded Signup. Do not require a `DemoRequest` row before `POST /v1/billing/trial`.

## Founding offer

First 10 paying brokerages, or until 31 Dec 2026, whichever comes first.

- Count a brokerage when the first `subscription.activated` (or the first `transaction.completed` that starts a subscription) lands. A trial does not consume a spot.
- **NEW** table `FoundingSpot` with `workspaceId` unique and `claimedAt`. Insert it in the same database transaction as the status flip to `active`. If the count is already 10 or the date is past 31 Dec 2026, set `founding = false` and check out the same price anyway until you have created stage-2 prices. There is no higher price yet, so “not founding” only changes the lock and the case-study obligation, not the amount.
- `priceLockedUntil` is 12 months, or 24 months when the price id is an annual one.
- The UI copy “N of 10 spots left” reads `10 - count(FoundingSpot)`. Never hard-code the number.
- Case study, logo, and the monthly call are a sales follow-up, not a billing state. Store `founding` so you can list them. Do not block the product on the case study.

Changing the price of an existing Paddle price changes what renewals charge. Do not edit the founding price amount. Add a new price when you raise prices for new customers.

## Checkout

Use Paddle.js (Billing overlay) from the onboarding billing step and from a billing page at `apps/web/src/app/(desk)/billing/page.tsx`. The client token is a client-side token (`PADDLE_CLIENT_TOKEN`). The API key (`PADDLE_API_KEY`) stays on the server.

**NEW** `POST /v1/billing/checkout` (owner only):

- Body `{ plan: "starter" | "growth" | "scale", interval: "month" | "year" }`.
- Server picks the price id from env. The client does not send a price id.
- Creates a Paddle customer if `paddleCustomerId` is null, using the owner’s email.
- Returns `{ transactionId }` or the Paddle checkout payload the overlay needs.
- Opens with `customData: { workspaceId }`. The webhook trusts `customData.workspaceId` only after the signature check, and only if that workspace’s `paddleCustomerId` is empty or matches the customer on the event.

Success URL is `/billing?checkout=return`. That page polls `GET /v1/billing`. It does not mark the workspace paid.

Customer portal: **NEW** `POST /v1/billing/portal` returns a Paddle customer-portal URL (authenticated owner). Cancel, payment-method update, and invoices happen there. You do not build those screens.

Sandbox: `PADDLE_ENV=sandbox` points the SDK and the API at sandbox. A test plan uses the sandbox price ids, which are different strings. Keep them in env, not in `plans.ts`.

## Webhooks

Paddle signs the body. Verify with `PADDLE_WEBHOOK_SECRET` using their documented HMAC on the raw body, before you parse it as the event you will act on. Reject with 401 on a bad signature. Use a timing-safe compare (`CryptoService.safeEqual`).

Then insert a `WebhookEvent`:

| Column | Value |
|---|---|
| `provider` | `"paddle"` (the default today is `"whatsapp"`; the column already exists) |
| `dedupeKey` | `paddle:` + the Paddle event id |
| `payload` | The JSON event |
| `workspaceId` | From `customData`, if it parses |
| `status` | `pending` |

The unique `dedupeKey` is the idempotency key. A duplicate delivery hits the unique constraint and returns 200 without a second job. This is the same inbox as Meta (`apps/api/src/webhook-inbox.ts`). Add a branch in the worker for `provider === "paddle"`. Do not run Paddle events through `parseCloudWebhook`.

Process on pg-boss, same as `webhook-jobs.ts`. Retries and the dead-letter list come for free. The admin webhook screen should show `provider` so a Paddle failure is not mistaken for a dropped lead.

Handle at least:

| Paddle event | Workspace write |
|---|---|
| `subscription.created` | Store ids. If status is `trialing`, set `billingStatus = trialing`. We do not use Paddle trials in v1, so this is a safety branch. |
| `subscription.activated` and `subscription.updated` when status is `active` | `billingStatus = active`, `plan` from the price id, `paidUntil` = current period end, `paddlePriceId`, founding spot. |
| `subscription.past_due` | `billingStatus = past_due`. Do not clear `paidUntil`. |
| `subscription.paused` | `billingStatus = paused`, force `shadowMode = true`. |
| `subscription.canceled` | `billingStatus = canceled`, force `shadowMode = true`. Access until `paidUntil`, then the same draft freeze as an ended trial. |
| `transaction.completed` | If the price is `PADDLE_PRICE_OVERAGE`, no plan change. Record the transaction id in `BillingCharge` so you do not charge that period twice. |
| `transaction.payment_failed` | Leave status to the subscription event. Do not double-write. |

Ignore unknown event types after storing them as `done`, so a new Paddle event does not retry forever.

**NEW** `BillingCharge`: `id`, `workspaceId`, `paddleTransactionId` unique, `kind` (`subscription` or `overage`), `periodStart`, `periodEnd`, `amountUsd`, `createdAt`.

## State machine

```mermaid
stateDiagram-v2
  [*] --> trialing: Start shadow trial
  trialing --> active: Checkout webhook
  trialing --> canceled: Day 14 with no subscription
  active --> past_due: Payment failed
  past_due --> active: Payment recovered
  past_due --> paused: Dunning exhausted
  active --> paused: Customer pauses in the portal
  paused --> active: Resume and payment succeeds
  active --> canceled: Customer cancels
  past_due --> canceled: Cancel while unpaid
  canceled --> active: New checkout
```

Map onto the columns:

| `billingStatus` | `plan` | `shadowMode` the server allows |
|---|---|---|
| `trialing` | `trial` | Forced true |
| `active` | `starter`, `growth`, or `scale` | Owner may turn it off if the live checklist passes |
| `past_due` | unchanged | Forced true after 3 days in `past_due`. During the first 3 days leave the current shadow flag so a card retry does not yank a live brokerage the same hour. |
| `paused` | unchanged | Forced true |
| `canceled` | unchanged until `paidUntil`, then stay canceled | Forced true |

`DeskService.updateSettings` is the place that already rejects an illegal `shadowMode` change (the area check). Add the billing check there. Also check at send time, in the path that actually delivers a WhatsApp message after approval, so a stale flag cannot send. If `billingStatus` is not `active`, an approval stays a draft and the approver sees “Billing is not active”.

`enterprise` is set only by an admin-app action, with an `AuditEvent`. No Paddle id. `paidUntil` is the date you were paid through. You update it by hand.

## Limits and the usage meter

Enforce on the API, not only in the wizard.

| Action | Check |
|---|---|
| `POST /v1/agents` and agent CSV apply | Active agents ≤ plan cap. Trial: 5. |
| `POST /v1/whatsapp/signup` for a new phone | Numbers ≤ plan cap. |
| Inbound lead that would count | If the workspace is already at the conversation cap, still store the lead and draft a reply. Do not drop the webhook. On a paid plan, show the overage warning. On a trial the 100-conversation cap is soft: replies continue, nothing is charged, and the desk, admin, and one owner email at 100 are the notices. |
| Knowledge uploads | Caps in doc 06. |

**Usage.** A lead conversation in a calendar month is a distinct `Conversation` where:

- `workspaceId` matches
- `channel` is `whatsapp`
- `isTest` is false
- `systemThread` is false
- at least one inbound `Message` in that month has `audience` of the lead

`Conversation` is unique on `[workspaceId, leadPhone]`, so a lead who messages in two months is one row. Count messages in the month, not `createdAt` on the conversation. Timezone is `Workspace.timezone` (Asia/Dubai).

**NEW** `GET /v1/billing` returns plan, status, `paidUntil`, `usage`, `cap`, `overageBlocks`, and `founding`. The costs page (`apps/web/src/app/(desk)/costs/page.tsx`) can link to it. Do not mix this meter with `CostEvent`, which is LLM and Meta cost, not the commercial allowance.

At 80% and 100% of the cap, send one email per threshold per month to the owner (`BillingNotice` row or a column pair on a small **NEW** `UsageNotice` table: `workspaceId`, `month`, `threshold`).

Overage blocks = `ceil(max(0, usage - cap) / 100)`. On `subscription.updated` at period rollover, if blocks > 0 and no `BillingCharge` exists for that period and kind `overage`, create a one-time Paddle charge for `blocks` × the overage price. If the charge fails, retry on the next daily job. Do not fail the subscription webhook because of it.

## Dunning and unpaid replies

Paddle retries the card. You do not build a retry schedule.

- `past_due` for less than 3 days: product keeps working as it did, including live if they were live.
- `past_due` for 3 days or more, or `paused`, or `canceled` after `paidUntil`: force shadow. Approvals can still send during the 3-day grace if they were live; after that, approval does not send. The inbox copy is: “Payment didn’t go through. Replies are drafts until billing is active.”
- The owner fixes the card in the portal. The webhook returns them to `active` and clears the force-shadow. It does not turn shadow off if they had chosen shadow themselves. Store **NEW** `shadowForced` (boolean) separate from `shadowMode`, and treat “effective shadow” as `shadowMode || shadowForced`.

## First-month guarantee

The public promise: if the median first reply on leads Sabbaq handles in the first paid month is not under 5 minutes, that month is refunded. It covers reply time, not sales.

Process, manual in v1:

1. The owner writes to you (billing page shows the address). Do not put a self-serve “refund me” button on the first version.
2. You run the existing metrics for that workspace and that month: `outcomeReport` / `deskMetrics` in `packages/core/src/metrics.ts`, channel `whatsapp`, phase `live`. The median is the strict one those functions already compute. Unanswered leads count as the slowest, which is the rule you already settled.
3. Only live sends count. A month spent entirely in shadow does not qualify, because the guarantee is about replies you sent, and shadow speed is approval time.
4. If the median is not under 5 minutes, create a Paddle refund (adjustment) for the subscription transaction of that month, in the Paddle dashboard. Note the adjustment id on an `AuditEvent` (`action: "billing.refund"`, `meta: { adjustmentId }`).
5. Do not refund overage, Meta fees, or a later month under this guarantee.

Automating the median check can come later. Automating the refund without a human click should not.

## Sandbox and the test plan

- A Paddle sandbox account, sandbox prices, and `PADDLE_ENV=sandbox` on a non-production API.
- One internal workspace walks: trial → checkout with a sandbox card → `active` → failed card → `past_due` → recovered → cancel.
- The webhook fixture test does not call Paddle. It posts a signed body (a test secret) and asserts the `Workspace` columns and that a second post does not double-apply.
- CI does not need sandbox credentials.

## What Paddle will ask to see before approval

The site must show, in public:

| Page | Status |
|---|---|
| Pricing | Done. `apps/site/src/app/[locale]/pricing/page.tsx` and `plans.ts`. |
| Terms | Stub. `apps/site/src/app/[locale]/terms/page.tsx` renders `ui.legal_*` placeholder copy. |
| Privacy | Stub, plus a short analytics paragraph. `apps/site/src/app/[locale]/privacy/page.tsx`. |
| Refund policy | **NEW** page. The guarantee text in `plans.ts` (`guarantee`) is the substance. It needs a stable URL, EN and AR, linked from the footer and from checkout. |

Paddle will not approve on stubs. Writing the legal text is not a coding task. Shipping the pages once you have the text is.

Also required in practice: a working contact email, the legal name you sell under, and a product that matches the description (software subscription, not a standalone consulting fee).

## Checklist

- [ ] Prices in env match the table above. The client cannot choose an amount.
- [ ] Trial starts with no card, `shadowMode` true, caps applied.
- [ ] A signed webhook moves `trialing` → `active` and sets `paidUntil`.
- [ ] A duplicate event id does not extend `paidUntil` twice.
- [ ] A bad signature returns 401 and writes no row.
- [ ] `past_due` older than 3 days forces shadow and does not send.
- [ ] Usage counts a lead once per Dubai calendar month, and ignores `isTest`.
- [ ] Overage is one `BillingCharge` per period.
- [ ] Founding spot count cannot exceed 10.
- [ ] Owner of workspace A cannot open a portal session for workspace B.
- [ ] Enterprise never hits Paddle.

## [WASEEM-ACTION]

- Create the Paddle seller account and finish identity checks. Pakistan is on their seller list; the payout still has to be a method they offer you (wire or Payoneer).
- Create the sandbox, then the live products and the seven prices. Paste the ids into the API env. Do not commit them.
- Set the webhook URL to `https://app-api.getsabbaq.com/v1/webhooks/paddle` and the secret into `PADDLE_WEBHOOK_SECRET`.
- Publish real terms, privacy, and a refund page (the copy has to be yours or your lawyer’s) and submit the site for approval.
- After approval, switch `PADDLE_ENV` to live. Until then the product button can stay “Start shadow trial” with checkout hidden behind a flag `BILLING_CHECKOUT_ENABLED`.
