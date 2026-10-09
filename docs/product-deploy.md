# Product deployment (app.getsabbaq.com)

Second Coolify deployment of this repo. The demo (`demo.getsabbaq.com`, `api.getsabbaq.com`) stays pinned to the git tag `demo-v1`. This deployment uses its own Postgres database and its own secrets. Do not copy secret values from the demo.

`PRODUCT_MODE` must be `1` on both the API and the dashboard. Leave it unset on the demo. Unset, blank, `0`, and `false` keep today's demo behaviour.

## Generate new values

Generate these for the product deployment. Do not reuse the demo values.

| Name | Where |
|---|---|
| `DATABASE_URL` | API. New Postgres 18 database |
| `DATA_ENCRYPTION_KEY` | API. Long random string. Encrypts WhatsApp tokens and PINs |
| `DESK_INTERNAL_KEY` | API and dashboard. Same value on both. Not a user password |
| `SESSION_SECRET` | API and dashboard. The same value on both. At least 32 characters. Signs the session cookie |
| `SUPERADMIN_PASSWORD` | API. First superadmin password. Hashed before it is stored |
| `WHATSAPP_VERIFY_TOKEN` | API. New random string. Not the demo token |

`SUPERADMIN_EMAIL` is the superadmin's email address (not a generated secret). Set it on the API together with `SUPERADMIN_PASSWORD`.

## API environment

| Name | Notes |
|---|---|
| `DATABASE_URL` | Product database. Newly generated. Add `connection_limit` for Prisma's pool (the API uses `connection_limit=10` when the parameter is omitted). pg-boss does not read that parameter; it keeps its own pool |
| `PRODUCT_MODE` | `1` |
| `SCHEDULER_ENABLED` | `true` on the single API process that should arm the SLA and token-health tick. `false` on every extra replica. Unset means `true`. Replicas with it off still process queued jobs. The tick is about every 15 seconds |
| `DESK_INTERNAL_KEY` | Newly generated. Same value as the dashboard. The dashboard still sends it. In product mode it is not enough on its own: the API also requires a signed session |
| `SESSION_SECRET` | Same newly generated value as the dashboard. The API verifies the session cookie |
| `DATA_ENCRYPTION_KEY` | Newly generated |
| `SUPERADMIN_EMAIL` | Bootstrap login |
| `SUPERADMIN_PASSWORD` | Newly generated |
| `PORT` | API port. Default `3001` |
| `PUBLIC_WEBHOOK_BASE_URL` | Public product API origin, no trailing slash. Per-WABA webhook overrides use this origin |
| `WHATSAPP_VERIFY_TOKEN` | Newly generated. Different from the demo. See below |
| `WHATSAPP_APP_SECRET` | Same Meta app |
| `WHATSAPP_GRAPH_VERSION` | `v21.0` unless Meta config says otherwise |
| `META_APP_ID` | Same Tech Provider app |
| `META_ES_CONFIG_ID` | Embedded Signup configuration |
| `WHATSAPP_TOKEN` | Leave blank. Product mode does not use the env test token |
| `WHATSAPP_PHONE_NUMBER_ID` | Leave blank |
| `LLM_PROVIDER` | `openai` or `gemini`, or leave blank |
| `OPENAI_API_KEY` | Optional |
| `OPENAI_REPLY_MODEL` | Default `gpt-4.1-mini` |
| `OPENAI_EXTRACT_MODEL` | Default `gpt-4.1-mini` |
| `OPENAI_TRANSCRIBE_MODEL` | Default `gpt-4o-mini-transcribe` |
| `OPENAI_REPLY_TIMEOUT_MS` | Default `4000` |
| `OPENAI_EXTRACT_TIMEOUT_MS` | Default `3000` |
| `OPENAI_DAILY_TOKEN_CAP` | Optional. Unset means no cap |
| `GEMINI_API_KEY` | Optional |
| `GEMINI_REPLY_MODEL` | Default `gemini-3.5-flash-lite` |
| `GEMINI_REPLY_FALLBACK_MODEL` | Optional |
| `GEMINI_EXTRACT_MODEL` | Default `gemini-3.5-flash-lite` |
| `GEMINI_TRANSCRIBE_MODEL` | Default `gemini-3.5-flash` |
| `GEMINI_REPLY_TIMEOUT_MS` | Default `4000` |
| `GEMINI_EXTRACT_TIMEOUT_MS` | Default `3000` |
| `SITE_ORIGINS` | Leave blank unless this API should accept the marketing-site demo form |
| `APP_ORIGIN` | Public dashboard origin, no trailing slash. Example shape: `https://app.getsabbaq.com`. Invite and reset links use it. When unset, links point at `http://127.0.0.1:3000` |
| `RESEND_API_KEY` | Resend API key for invite and password-reset email. When unset, the API does not send mail |
| `EMAIL_FROM` | From address Resend will accept, for example `Sabbaq <desk@getsabbaq.com>`. Both this and `RESEND_API_KEY` must be set or mail is skipped |

`DEMO_PASSWORD` is ignored while `PRODUCT_MODE=1`.

When `RESEND_API_KEY` or `EMAIL_FROM` is unset, the API logs a redacted line (no link, no full address) and the workspace screen shows the invite or reset link so concierge onboarding still works. Login attempts are limited in memory on each API process: 8 failures per email and 30 per IP in 15 minutes.

## Dashboard environment

| Name | Notes |
|---|---|
| `PRODUCT_MODE` | `1` |
| `API_URL` | Coolify internal URL of the product API. Not the public URL |
| `DESK_INTERNAL_KEY` | Same newly generated value as the API |
| `SESSION_SECRET` | Same newly generated value as the API. At least 32 characters |
| `PORT` | Dashboard port. Default `3000` |

Leave `DEMO_PASSWORD` unset. The shared password login is refused.

`PRODUCT_MODE` is read when the dashboard process handles a request. Set it on the running service, not only at image build.

## Migrate and bootstrap

The API image already runs migrations before the process starts:

```bash
pnpm exec prisma migrate deploy && node dist/main.js
```

From a checkout, with `DATABASE_URL` pointing at the empty product database:

```bash
pnpm install
pnpm --filter @sabbaq/core build
pnpm db:migrate
```

`pnpm db:migrate` is `prisma migrate deploy` for the API. Do not run `pnpm db:seed` or `prisma migrate reset`. In product mode the seed script returns without writing Meridian Properties. The API also skips `ensureSeed()` on boot and on `getSettings()`.

On API start, if both `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` are set and that user does not exist, the API creates the superadmin. A superadmin has no brokerage workspace until they open one. The first boot does not create a blank `home` workspace. Sign in on the dashboard with that email and password, create a brokerage from Workspaces, and invite its owner. A second boot does not create another user.

Changing a password, removing a user, or choosing Sign out everywhere bumps `User.sessionVersion` and invalidates that user's signed sessions.

There is no separate bootstrap command.

## Public routes

With `PRODUCT_MODE=1`, a request that only carries `DESK_INTERNAL_KEY` plus `x-workspace-id` or `x-superadmin` is rejected. The dashboard forwards the signed session cookie as `x-desk-session`. The API reads the user from that signature and from the database. Workspace, role, and superadmin do not come from those headers. A workspace route with no workspace returns 401.

These stay reachable without a session:

- `/health` and `/v1/health`
- `/v1/webhooks/whatsapp` and `/v1/webhooks/whatsapp/:slug`
- `POST /v1/public/demo-request`
- `/v1/admin/demo-desk`, which still requires `ADMIN_API_KEY`

`POST /v1/auth/login`, `/v1/auth/forgot`, `/v1/auth/reset`, and `/v1/auth/accept` also skip the session check. They still require `DESK_INTERNAL_KEY`, and the dashboard is the only caller. Forgot-password never returns the link. When mail is not configured, a signed-in owner or superadmin can copy a reset or invite link from the desk.

Roles are enforced on the API. An owner can manage billing, WhatsApp connect, and users. A manager can use the inbox, replies, and the rest of settings. A superadmin can open any workspace, create workspaces, and invite owners. The dashboard hides actions the role cannot perform.

The network split is unchanged: prefer to keep the dashboard API on Coolify's internal network, and publish only what the webhook needs. `DESK_INTERNAL_KEY` still must not reach a browser.

Generate a separate `WHATSAPP_VERIFY_TOKEN` for the product API. Meta's app-level callback stays on the demo API at `api.getsabbaq.com` and keeps the demo token. Do not copy that token onto the product, and do not rotate it for this deploy. The product value is what you set when configuring a per-WABA webhook override. The product API verifies it on `GET /v1/webhooks/whatsapp/home`.

## Webhook inbox

`POST /v1/webhooks/whatsapp` and `POST /v1/webhooks/whatsapp/:slug` insert one `WebhookEvent` row per inbound message and per status before they return 200. The dedupe key is the Meta message id for messages and `status:<id>:<status>` for statuses. A duplicate delivery hits the unique key and does not create a second row. If that insert fails, the API returns 500 so Meta retries. The API then enqueues the row on pg-boss, which runs inside the API process and uses the same Postgres. There is no Redis.

pg-boss creates and migrates its own schema the first time the API starts. The default schema name is `pgboss`. It is not part of the Prisma migration. A redeploy of the demo stack, which runs this same code with `PRODUCT_MODE` unset, creates that schema in the demo database and adds `WebhookEvent` when migrations run. No new variable is required. Leave `SCHEDULER_ENABLED` unset on the one API process that should arm the tick, and set it to `false` on extra replicas.

pg-boss cron does not run faster than once a minute, so the SLA and token-health tick is a singleton job the publisher sends again about every 15 seconds. The scheduler queue expires in 60 seconds, the same limit as the tick transaction. An advisory lock still lets only one instance do the work. On startup the API removes the old `*/5` `scheduler-tick` schedule row and deletes stored or queued `scheduler-tick` jobs left by that cron. The publisher then arms the 15 second tick.

Webhook jobs use the queue `webhook-ingest-v2` (`key_strict_fifo`, batch size 1, five workers, poll 0.5s). The previous queue `webhook-ingest` keeps its original policy and is not deleted. Startup deletes queued and stored jobs on that old queue, then re-enqueues pending and processing `WebhookEvent` rows onto `webhook-ingest-v2`. A worker never fails the pg-boss job: the row records the error and `nextAttemptAt`, and the job completes. The same lead's later messages wait until the earlier row is `done` or `dead`, then proceed. A failure on one lead does not fail or block another lead. If pg-boss fails to start, the API keeps accepting webhooks (the row is stored, then 200) and retries the queue in the background.

The reply path writes a `reply_started` message, keyed by the inbound id, before it calls WhatsApp. A retry that finds that row, or a later sent reply for the same inbound, does not send again. Processing does not hold a second pool connection for a per-lead lock during the send. Set `connection_limit` on `DATABASE_URL` when you want a different Prisma pool size than 10.

A message or status with no Meta id is stored under a `hash:` key of the event and a warning is logged. It is not dropped. If an inbound message is already stored and the retry will not send a reply, the desk writes an internal manager alert on that conversation. The alert is skipped for handed-off and human-mode conversations, and a reply counts only when it was sent after that inbound.

| Name | Default | Notes |
|---|---|---|
| `PGBOSS_SCHEMA` | `pgboss` | Schema pg-boss owns. Letters, numbers, and underscore only. Anything else falls back to `pgboss` |
| `WEBHOOK_INBOX_MAX_ATTEMPTS` | `5` | After this many processing attempts the row becomes `dead` |
| `WEBHOOK_INBOX_STALE_MINUTES` | `5` | On the 15 second scheduler tick, pending or processing rows older than this are queued again. Boot also re-queues every pending or processing row onto `webhook-ingest-v2` |
| `WEBHOOK_INBOX_RETRY_SECONDS` | `2` | Base delay. Each retry waits twice as long as the previous one |

Processing uses the same phone-number lookup as before, then `withWorkspace` for the brokerage write. The same Meta message id cannot create a second inbound message or a second reply: the worker checks `Message.waMessageId`, and a unique violation on that column is treated as already handled. Status updates still only move forward (`sent`, then `delivered`, then `read`).

Inspect dead letters without opening payload bodies:

```sql
SELECT id, "workspaceId", status, attempts, "lastError", "receivedAt", "processedAt", "nextAttemptAt"
FROM "WebhookEvent"
WHERE status IN ('failed', 'dead')
ORDER BY "receivedAt" DESC
LIMIT 100;
```

A superadmin can list the same columns at `GET /v1/admin/superadmin/webhook-events` and retry one row with `POST /v1/admin/superadmin/webhook-events/:id/retry`. The dashboard Workspaces page shows the list and a Retry button. Retry sets the row back to `pending` and enqueues it. pg-boss job rows live in `"pgboss".job` (or `PGBOSS_SCHEMA`). Prefer the retry endpoint. Do not edit those rows by hand.
