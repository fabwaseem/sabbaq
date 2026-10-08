# Admin desk deploy

Internal desk for marketing-site demo requests. Hostname: `admin.getsabbaq.com`. Waseem reviews the app before it is exposed. Cloudflare Access sits in front of it. Only his Google account should be allowed through.

The app is `apps/admin`. It is a Next.js server. The browser never calls the API and never sees `ADMIN_API_KEY`.

## What DevOps sets

Names only. Generate values in the secret store. Do not commit them.

### API service (`apps/api`)

| Name | Notes |
|---|---|
| `ADMIN_API_KEY` | Shared with the admin app. At least 32 random characters. When unset or shorter, `GET` and `PATCH /v1/admin/demo-desk` stay closed. |

Apply the migration `20261008280000_demo_request_admin` with the API image start command (`prisma migrate deploy`). Existing rows stay `status = new`.

### Admin service (`apps/admin`)

| Name | Notes |
|---|---|
| `ADMIN_API_KEY` | Same value as the API. Server-side only. |
| `API_URL` | API base URL. Internal Coolify address, or `https://api.getsabbaq.com`. No userinfo in the URL. |
| `CF_ACCESS_TEAM_DOMAIN` | Access team host, without a scheme. Example shape: `<team>.cloudflareaccess.com`. |
| `CF_ACCESS_AUD` | Access application AUD tag. |
| `NODE_ENV` | `production` in the image. Do not set `development` on the server. |
| `PORT` | Container port. The image defaults to `3000`. |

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

The admin **server** calls:

- `GET /v1/admin/demo-desk`
- `PATCH /v1/admin/demo-desk/:id`

It sends `Authorization: Bearer <ADMIN_API_KEY>` and `x-admin-actor` (the Access email). It does not forward `Origin`, cookies, or `Sec-Fetch-Site`. Those headers are rejected, and the routes do not send CORS allow-origin. Do not add the admin host to `SITE_ORIGINS`.

`POST /v1/public/demo-request` is unchanged. `GET /v1/admin/demo-requests` is unchanged (desk key plus `x-superadmin`).

## Cloudflare Access

- Application hostname: `admin.getsabbaq.com`.
- Identity: Google. Policy: allow only Waseem's account. No bypass policy.
- The app reads `Cf-Access-Jwt-Assertion` on every path except `GET /health`.
- Issuer it expects: `https://<CF_ACCESS_TEAM_DOMAIN>`.
- Audience it expects: `CF_ACCESS_AUD`.
- JWKS: `https://<CF_ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs` (RS256).
- A missing or invalid token gets `401` and the text `Sign-in required`. The signed-in email is shown in the header.

`GET /health` returns `{ "ok": true }` with no data so a container healthcheck can hit the process directly. Point Coolify at `/health`. The public hostname should still be behind Access, including `/health` if the proxy covers the whole host.

## CI

`apps/admin` is outside the pnpm workspace, same as `apps/site`, so the API and dashboard images do not install it. A workflow that only runs `pnpm test` at the repo root does not run the admin checks. Add:

```yaml
- name: Admin
  working-directory: apps/admin
  run: |
    pnpm install --frozen-lockfile
    pnpm typecheck
    pnpm test
```
