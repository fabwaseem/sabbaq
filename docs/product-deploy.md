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
| `SESSION_SECRET` | Dashboard. At least 32 characters. Signs the session cookie |
| `SUPERADMIN_PASSWORD` | API. First superadmin password. Hashed before it is stored |

`SUPERADMIN_EMAIL` is the superadmin's email address (not a generated secret). Set it on the API together with `SUPERADMIN_PASSWORD`.

## API environment

| Name | Notes |
|---|---|
| `DATABASE_URL` | Product database. Newly generated |
| `PRODUCT_MODE` | `1` |
| `SCHEDULER_ENABLED` | `true` on the single API process that should run the SLA and token-health timer. `false` on every extra replica. Unset means `true` |
| `DESK_INTERNAL_KEY` | Newly generated. Same value as the dashboard |
| `DATA_ENCRYPTION_KEY` | Newly generated |
| `SUPERADMIN_EMAIL` | Bootstrap login |
| `SUPERADMIN_PASSWORD` | Newly generated |
| `PORT` | API port. Default `3001` |
| `PUBLIC_WEBHOOK_BASE_URL` | Public product API origin, no trailing slash. Used later for a per-WABA webhook override |
| `WHATSAPP_VERIFY_TOKEN` | Existing Tech Provider app. Do not rotate it for this deploy |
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

`DEMO_PASSWORD` is ignored while `PRODUCT_MODE=1`.

## Dashboard environment

| Name | Notes |
|---|---|
| `PRODUCT_MODE` | `1` |
| `API_URL` | Coolify internal URL of the product API. Not the public URL |
| `DESK_INTERNAL_KEY` | Same newly generated value as the API |
| `SESSION_SECRET` | Newly generated. At least 32 characters |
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
pnpm --filter @awwal/core build
pnpm db:migrate
```

`pnpm db:migrate` is `prisma migrate deploy` for the API. Do not run `pnpm db:seed` or `prisma migrate reset`. In product mode the seed script returns without writing Meridian Properties. The API also skips `ensureSeed()` on boot and on `getSettings()`.

On API start, if both `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` are set and that user does not exist, the API creates the superadmin. `User.workspaceId` is required, so the first boot also creates one blank workspace (`slug` `home`, name `Home`) with no agents, no listings, simulator off, fixed demo slots off, and leak-report numbers at 0. It is not the demo brokerage. Sign in on the dashboard with that email and password, then create real brokerages from Workspaces. A second boot does not create another user or another home workspace.

There is no separate bootstrap command.

## Public routes

Later, only `/v1/webhooks/*` and health (`/health`, `/v1/health`) should be reachable from the public internet. The dashboard API stays on Coolify's internal network. This deploy does not enforce that. M1 will. Until then, do not publish the API host beyond what the webhook needs, and keep `DESK_INTERNAL_KEY` off any browser.
