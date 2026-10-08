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

Railway: root directory `/apps/site`, config file `/apps/site/railway.json`, watch paths `/apps/site/**`.
