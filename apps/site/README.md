# Sabbaq marketing site

Next.js app for getsabbaq.com. Copy, legal text, prices and brand files live in `content/site` and are imported from there.

```bash
pnpm install --ignore-workspace
pnpm dev
pnpm lint
pnpm exec tsc --noEmit
pnpm test
pnpm build
```

The production image is built from the repository root:

```bash
docker build -f apps/site/Dockerfile .
```

The container runs `node server.js` on port 3000.
