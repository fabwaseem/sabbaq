# Admin console deploy

Internal console for Sabbaq. Hostname: `admin.getsabbaq.com`. Cloudflare Access sits in front of it.

The app is `apps/admin`. It is a Next.js server. The browser never calls the API and never sees `ADMIN_API_KEY`.

The old demo desk, workspace list, webhook inbox, and guarantee refund pages redirect into the console. `/v1/admin/demo-desk` and `/v1/admin/console` are no longer registered.

Copy any `DemoRequest` rows you still need before stopping the demo deployment. Remove `DEMO_API_URL`, `DEMO_ADMIN_API_KEY`, and `PRODUCT_ADMIN_API_KEY` in Coolify after that copy, not before.

## What DevOps sets

Names only. Generate values in the secret store. Do not commit them.

### API service (`apps/api`)

| Name | Notes |
|---|---|
| `ADMIN_API_KEY` | Shared with the admin app. At least 32 random characters. The admin server sends it on session and console calls. `GET /v1/admin/me` uses the admin session cookie, not this key. |
| `ADMIN_BOOTSTRAP_EMAIL` | First console owner. Ignored unless it equals `SUPERADMIN_EMAIL` and the `AdminUser` table is empty. |
| `ADMIN_BOOTSTRAP_PASSWORD` | Hashed once when that owner row is inserted. Rotate it in the console, then remove it from the secret store. |
| `SUPERADMIN_EMAIL` | Must match `ADMIN_BOOTSTRAP_EMAIL` or the bootstrap insert is skipped. |

### Admin service (`apps/admin`)

| Name | Notes |
|---|---|
| `API_URL` | Product API origin (`https://app-api.getsabbaq.com`). No userinfo. `PRODUCT_API_URL` is still accepted when `API_URL` is unset. |
| `ADMIN_API_KEY` | Same value as the API service. Server-side only. |
| `CF_ACCESS_TEAM_DOMAIN` | Access team host, without a scheme. Example shape: `<team>.cloudflareaccess.com`. |
| `CF_ACCESS_AUD` | Access application AUD tag. |
| `NODE_ENV` | `production` in the image. Do not set `development` on the server. |
| `PORT` | Container port. The image defaults to `3000`. |

The admin app no longer reads `DEMO_API_URL`, `DEMO_ADMIN_API_KEY`, or `PRODUCT_ADMIN_API_KEY`. `API_URL` is the product API origin. `PRODUCT_API_URL` is used only when `API_URL` is unset. `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` belong on the API, not on this app.

Local only, ignored unless `NODE_ENV` is exactly `development`:

| Name | Notes |
|---|---|
| `CF_ACCESS_DEV_BYPASS` | Set to `1` to skip JWT checks on a laptop. |
| `CF_ACCESS_DEV_EMAIL` | Email shown in the header while the bypass is on. |

Do not set `CF_ACCESS_DEV_BYPASS` on Coolify.

## Build and run

From the repo, with context `apps/admin` (this package has its own lockfile):

```bash
docker build -f apps/admin/Dockerfile apps/admin
```

The image runs `node server.js` from the Next standalone output. Coolify root directory: `apps/admin`. Dockerfile: `Dockerfile`.

Local typecheck and tests, after `pnpm install` inside `apps/admin`:

```bash
pnpm --dir apps/admin typecheck
pnpm --dir apps/admin test
```

The root scripts `pnpm typecheck:admin` and `pnpm test:admin` call the same commands.

## How it reaches the API

The admin server calls `/v1/admin/*` on `API_URL` with `Authorization: Bearer <ADMIN_API_KEY>` and the `sabbaq_admin` cookie. It does not forward `Origin` or browser fetch metadata.

`GET /v1/admin/me` is authorized by that cookie. The admin key guard is not on that route.

## Cloudflare Access

- Application hostname: `admin.getsabbaq.com`.
- Identity: Google. Policy: allow only the operator account. No bypass policy.
- The app reads `Cf-Access-Jwt-Assertion` on every path except `GET /health`.
- Issuer it expects: `https://<CF_ACCESS_TEAM_DOMAIN>`.
- Audience it expects: `CF_ACCESS_AUD`.
- JWKS: `https://<CF_ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs` (RS256).
- A missing or invalid token gets `401` and the text `Sign-in required`.

`GET /health` returns `{ "ok": true }` with no data so a container healthcheck can hit the process directly. Point Coolify at `/health`.

## CI

`apps/admin` is outside the pnpm workspace, same as `apps/site`. `.github/workflows/ci.yml` installs it with `pnpm install --ignore-workspace --frozen-lockfile`, then runs `pnpm --ignore-workspace typecheck` and `pnpm --ignore-workspace test`. Root `pnpm test` still does not include it.
