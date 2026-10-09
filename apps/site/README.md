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

`pnpm indexnow` reads `https://getsabbaq.com/sitemap.xml` and submits it to IndexNow. Run it on purpose. It is not part of the build.

Coolify: root directory `apps/site`, Dockerfile `Dockerfile`. The image build is `pnpm build`. The image start is `node server.js` from the Next standalone output.
