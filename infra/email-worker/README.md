# Inbound email worker

Cloudflare Email Routing receives mail for `in.getsabbaq.com` and this worker POSTs the raw MIME to `POST /v1/webhooks/inbound-email`.

This directory is not part of the pnpm workspace and it is not deployed by CI.

## Manual setup

1. In Cloudflare, add `in.getsabbaq.com` (or the parent zone) and turn on Email Routing.
2. Publish the MX records Cloudflare shows for that hostname. Mail for `leads+<workspace>-<token>@in.getsabbaq.com` will not arrive until those records are live.
3. Add a catch-all Email Routing rule for `in.getsabbaq.com` that sends to this worker. Each workspace address is unique, so a single catch-all is the route that covers them.
4. Set the shared secret (the same value as API `INBOUND_EMAIL_SECRET`). Do not put it in `wrangler.toml`:

```bash
npx wrangler secret put INBOUND_EMAIL_SECRET
```

5. Point `SABBAQ_INBOUND_URL` at the product API, then deploy:

```bash
npx wrangler deploy
```

The worker signs the raw bytes with HMAC-SHA256 and sends the hex digest in `x-sabbaq-signature`. Messages over 256 KiB are rejected. If the API is down, the worker throws after three attempts so Email Routing can retry. `setReject` is only used for a permanent refusal.
