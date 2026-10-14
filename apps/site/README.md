# Sabbaq site

Self-contained Next.js app. It is excluded from the pnpm workspace.

```bash
cd apps/site
pnpm install --ignore-workspace
pnpm dev
```

Production:

```bash
pnpm build
pnpm start:next
```

`NEXT_PUBLIC_SITE_URL`, booking URL, WhatsApp number, API URL and indexing stay unset on the preview. The demo-request endpoint is added in PR-A. Arabic copy still needs a native-speaker review.

## Product app links

Trial, sign-in, and other links into the product app stay off unless `NEXT_PUBLIC_APP_LINKS_ENABLED` is exactly `true`. Signup and login URLs use `NEXT_PUBLIC_APP_URL`, which already exists and defaults to `https://app.getsabbaq.com` (for example `https://app.getsabbaq.com/signup?locale=en`).

Both are build-time variables. Next.js inlines `NEXT_PUBLIC_*` during `pnpm build`, and the Dockerfile declares them as build args so Coolify can pass them. Mark them available at build time. Setting them only on the running container does not change the pages. Leave `NEXT_PUBLIC_APP_LINKS_ENABLED` unset in production. On the dev site, set it to `true` and set `NEXT_PUBLIC_APP_URL` to `https://dev-app.getsabbaq.com`.

## Analytics

These are build-time variables (`NEXT_PUBLIC_*` is baked in, so a change needs a rebuild). Leave them unset on previews and in CI. If either Umami variable is missing, the tracker is not rendered. If the GA id is missing, the Google tag and the consent bar are not rendered.

| Variable | Production |
| --- | --- |
| `NEXT_PUBLIC_UMAMI_SRC` | `https://stats.getsabbaq.com/script.js` |
| `NEXT_PUBLIC_UMAMI_WEBSITE_ID` | `eb15dfba-1af3-4ecb-97b1-0cfcd02dee78` |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | `G-XFVC7XBS9S` |

Umami is limited to `getsabbaq.com`. To exclude your own visits, run this in the browser console on the site:

```js
localStorage.setItem('umami.disabled','1')
```

After a production deploy, submit the live sitemap to IndexNow yourself. The site package sits outside the workspace, so the command is:

```bash
pnpm --dir apps/site indexnow
```

That is `pnpm indexnow` inside `apps/site` (`@sabbaq/site`). It reads `https://getsabbaq.com/sitemap.xml` and posts it. Do not run it from CI, and do not add it to the image start command.

Coolify: root directory `apps/site`, Dockerfile `Dockerfile`. The image build is `pnpm build`. The image start is `node server.js` from the Next standalone output.
