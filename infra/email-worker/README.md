# Inbound email worker

Cloudflare Email Routing receives mail for `in.getsabbaq.com` and this worker POSTs the raw MIME to `POST /v1/webhooks/inbound-email`.

This directory is not part of the pnpm workspace and it is not deployed by CI.

## Manual setup

1. In Cloudflare, add `in.getsabbaq.com` (or the parent zone) and turn on Email Routing.
2. Publish the MX records Cloudflare shows for that hostname. Mail for `leads+<workspace>-<token>@in.getsabbaq.com` will not arrive until those records are live.
3. Add a literal Email Routing rule for `leads@in.getsabbaq.com` that sends to this worker, and turn on subaddressing so `leads+<slug>-<token>@in.getsabbaq.com` matches it (Cloudflare's catch-all is apex-only).
4. Set the shared secret (the same value as API `INBOUND_EMAIL_SECRET`). Do not put it in `wrangler.toml`:

```bash
npx wrangler secret put INBOUND_EMAIL_SECRET
```

5. `SABBAQ_INBOUND_URL` is `https://app-api.getsabbaq.com/v1/webhooks/inbound-email`. Deploy:

```bash
npx wrangler deploy
```

The worker sends the SMTP envelope as headers: `x-sabbaq-envelope-to` (`message.to`, the real `leads+<slug>-<token>@in.getsabbaq.com` recipient) and `x-sabbaq-envelope-from` (`message.from`). A Gmail auto-forward keeps the agent's own address in `To:`, so the API resolves the workspace from the envelope recipient first, then from To, Cc, Delivered-To, X-Forwarded-To, and X-Original-To.

`x-sabbaq-signature` is `v2=<hex>`: HMAC-SHA256 with `INBOUND_EMAIL_SECRET` over `sabbaq-inbound-v2\n<envelope-to>\n<envelope-from>\n` followed by the raw bytes. The API refuses a request whose envelope headers do not match the signature, and refuses the legacy body-only signature (`<hex>` or `sha256=<hex>`) when envelope headers are present. Deploy the API before the worker.

Gmail forwarding confirmations (from `forwarding-noreply@google.com`) are stored, not treated as leads. The code and the Google confirmation link appear in Settings under Portal lead email.

Messages over 256 KiB are rejected before they are sent. A 400 from the API (a malformed message) is a permanent bounce. Any other response, including 401, 404, 413, 429, and 5xx, is thrown after three attempts so Email Routing retries or holds the mail.
