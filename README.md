# Sabbaq

[![CI](https://github.com/fabwaseem/sabbaq/actions/workflows/ci.yml/badge.svg)](https://github.com/fabwaseem/sabbaq/actions/workflows/ci.yml)

Sabbaq (سبّاق) is the WhatsApp lead desk at [getsabbaq.com](https://getsabbaq.com). A lead messages a brokerage number. The assistant replies in Arabic or English, qualifies the enquiry, suggests that brokerage's listings, and hands the lead to an agent. A viewing is confirmed only when an agent confirms it.

## Monorepo

| Path | Package | Role |
|---|---|---|
| `apps/api` | `@sabbaq/api` | NestJS API: webhook, inbox, settings, auth |
| `apps/web` | `@sabbaq/web` | Next.js dashboard |
| `apps/site` | `@sabbaq/site` | Marketing site. Own lockfile, outside the pnpm workspace |
| `apps/admin` | `@sabbaq/admin` | Internal desk for marketing-site demo requests. Own lockfile, outside the pnpm workspace |
| `packages/core` | `@sabbaq/core` | Qualification, guardrails, routing, listing match |

The workspace is `packages/*` and `apps/*`, excluding `apps/site` and `apps/admin`. Postgres holds conversations, messages, listings, agents, and cost events.

## Local development

Node 22 and pnpm 10.

```bash
cp .env.example .env
docker compose up postgres -d
pnpm install
pnpm --filter @sabbaq/core build
pnpm db:migrate
pnpm dev
```

`pnpm dev` builds `@sabbaq/core`, then starts the API and the dashboard.

- Dashboard: http://localhost:3000
- API: http://localhost:3001/v1/health

The dashboard password is `DEMO_PASSWORD`. The API and dashboard share `DESK_INTERNAL_KEY` and `SESSION_SECRET`.

Site and admin install on their own:

```bash
pnpm --dir apps/site install --ignore-workspace
pnpm --dir apps/site dev

pnpm --dir apps/admin install --ignore-workspace
pnpm --dir apps/admin dev
```

API and dashboard together, once Docker is available:

```bash
cp .env.example .env
docker compose up --build
```

## Tests

```bash
pnpm test
pnpm --filter @sabbaq/web test
pnpm typecheck:admin
pnpm test:admin
pnpm --dir apps/site test
```

`pnpm test` runs `@sabbaq/core` and `@sabbaq/api`. Dashboard, site, and admin tests are separate. CI runs the same set, plus typecheck and `pnpm audit`.

## Environment

Names only. Put values in the secret store or in an uncommitted `.env`. `.env.example` lists the API and dashboard names, plus the marketing-site app link names. Do not commit values.

API and dashboard:

`DATABASE_URL`, `DEMO_PASSWORD`, `SESSION_SECRET`, `PRODUCT_MODE`, `SCHEDULER_ENABLED`, `DESK_INTERNAL_KEY`, `APP_ORIGIN`, `RESEND_API_KEY`, `EMAIL_FROM`, `INBOUND_EMAIL_ENABLED`, `INBOUND_EMAIL_SECRET`, `API_URL`, `PORT`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_GRAPH_VERSION`, `META_APP_ID`, `META_ES_CONFIG_ID`, `PUBLIC_WEBHOOK_BASE_URL`, `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`, `SITE_ORIGINS`, `DATA_ENCRYPTION_KEY`, `ENCRYPTION_KEY_V2`, `ENCRYPTION_SALT_V2`, `LLM_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_REPLY_MODEL`, `OPENAI_EXTRACT_MODEL`, `OPENAI_TRANSCRIBE_MODEL`, `OPENAI_REPLY_TIMEOUT_MS`, `OPENAI_EXTRACT_TIMEOUT_MS`, `OPENAI_DAILY_TOKEN_CAP`, `GEMINI_API_KEY`, `GEMINI_REPLY_MODEL`, `GEMINI_REPLY_FALLBACK_MODEL`, `GEMINI_EXTRACT_MODEL`, `GEMINI_TRANSCRIBE_MODEL`, `GEMINI_REPLY_TIMEOUT_MS`, `GEMINI_EXTRACT_TIMEOUT_MS`, `LLM_GEMINI_DISCLOSED`, `ADMIN_API_KEY`, `NODE_ENV`.

Marketing site (`apps/site`):

`NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_BOOKING_URL`, `NEXT_PUBLIC_CALENDAR_URL`, `NEXT_PUBLIC_WHATSAPP_NUMBER`, `NEXT_PUBLIC_WHATSAPP`, `NEXT_PUBLIC_VIDEO_URL`, `NEXT_PUBLIC_REPLY_KEYWORD_AR`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_ALLOW_INDEXING`, `NEXT_PUBLIC_PRIVACY_URL`, `NEXT_PUBLIC_TERMS_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_APP_LINKS_ENABLED`, `SITE_INDEXING`, `CONTENT_PREVIEW`, `RAILWAY_PUBLIC_DOMAIN`.

`NEXT_PUBLIC_APP_URL` and `NEXT_PUBLIC_APP_LINKS_ENABLED` are read when the site image builds. Unset, product links stay off and the app origin stays `https://app.getsabbaq.com`. See [apps/site/README.md](apps/site/README.md).

Admin (`apps/admin`):

`ADMIN_API_KEY`, `API_URL`, `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `NODE_ENV`, `PORT`, `CF_ACCESS_DEV_BYPASS`, `CF_ACCESS_DEV_EMAIL`.

`CF_ACCESS_DEV_BYPASS` is local only. Do not set it on the server.

## Deployment

Production runs on Coolify on a VPS, with Cloudflare in front of the public hostnames. Each app uses the Dockerfile in this repo. Dockerfile paths and the paths copied out of the build stay as they are.

### API

- Dockerfile: `apps/api/Dockerfile`
- Build context: repository root
- Image build: `pnpm --filter @sabbaq/core build && pnpm --filter @sabbaq/api build`
- Image start: `pnpm exec prisma migrate deploy && node dist/main.js`
- Working directory in the image: `/app/apps/api`
- Port: `3001`
- Health check: `/v1/health`

### Dashboard

- Dockerfile: `apps/web/Dockerfile`
- Build context: repository root
- Image build: `pnpm --filter @sabbaq/core build && pnpm --filter @sabbaq/web build`
- Image start: `pnpm start`
- Working directory in the image: `/app/apps/web`
- Port: `3000`

### Marketing site

- Dockerfile: `apps/site/Dockerfile`
- Coolify root directory: `apps/site`
- Image build: `pnpm build`
- Image start: `node server.js`
- The runtime image copies `.next/standalone`, `.next/static`, and `public`
- Port: `3000`

### Admin

- Dockerfile: `apps/admin/Dockerfile`
- Coolify root directory: `apps/admin`
- Image build: `pnpm build`
- Image start: `node server.js`
- The runtime image copies `.next/standalone`, `.next/static`, and `public`
- Port: `3000`
- Health check: `/health`
- Cloudflare Access sits in front of the public hostname

Product environment and bootstrap: [docs/product-deploy.md](docs/product-deploy.md). Admin environment and Access: [docs/admin-deploy.md](docs/admin-deploy.md). Site notes: [apps/site/README.md](apps/site/README.md).

The image start commands do not use a pnpm `--filter`. A Coolify app that overrides the Dockerfile build needs the `@sabbaq/*` filters above.
