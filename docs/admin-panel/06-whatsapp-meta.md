# 06. WhatsApp and Meta

Every connected number, every template, and every webhook row. The brokerage connects a number itself (`OnboardingService.complete`, Embedded Signup). You watch it and you repair the rows that get stuck. You do not paste access tokens into this UI.

## Numbers

`WhatsAppConnection` is no longer unique on `workspaceId`. Two phones can share a `wabaId`. `label` and `isPrimary` exist. Token ciphertext is `accessTokenEnc`. Health is `tokenHealth` in `packages/core/src/token-expiry.ts`: `ok`, `expiring` (inside 14 days), `expired`, `invalid`, `missing`. The scheduler tick checks tokens and sends reminder stages 14, 7, and 3 (`tokenReminderStage`).

Route: `/(console)/whatsapp`. `GET /v1/admin/whatsapp/numbers`.

Columns: workspace brand, label, display number (masked unless `support.unmask`), `phoneNumberId`, `wabaId`, primary, `tokenHealth`, `tokenExpiresAt`, `connectedAt`.

**NEW** columns on `WhatsAppConnection`, all nullable, filled by the existing token-health tick when it already calls Graph, or by a manual refresh:

| Column | Source |
|---|---|
| `qualityRating` | Graph phone-number field `quality_rating`, stored as the string Meta returns. |
| `messagingLimit` | Graph `messaging_limit_tier` or the current throughput field the tick already sees. Store the raw string. |
| `webhookSubscribed` | Boolean. True when the app subscription check the connect flow already performs succeeds. |

If the tick does not currently request those fields, the refresh action adds them to that one Graph call. Do not add a second poller. Manual refresh is `POST /v1/admin/whatsapp/numbers/:id/refresh` (`whatsapp.write`). It updates the three columns and `tokenCheckedAt`. Audit `whatsapp.refresh`. The handler never returns the token.

A number whose `tokenHealth` is `expired` or `invalid` is an overview alert. The action on this page is “reset reminder” (clears `tokenReminderStage`) and a link to the workspace. Reconnect stays a brokerage action in the wizard.

## Templates

`WhatsAppTemplate` is unique on `(workspaceId, name, language)`. Status and `error` are the last Meta result. Names and bodies live in `packages/core/src/templates.ts` (the v2 set and the older static bodies).

Route: `/(console)/whatsapp/templates`. `GET /v1/admin/whatsapp/templates`.

Filters: workspace, status, language, name. Error text is shown. Body text is not stored on the row; the UI can show the canonical body from `templates.ts` when the name matches a known template, and “Custom” when it does not.

Actions, `whatsapp.write`:

| Action | Route | Behaviour |
|---|---|---|
| Sync one workspace | `POST /v1/admin/whatsapp/workspaces/:id/templates/sync` | Same service as `POST /v1/whatsapp/templates/sync`. |
| Submit missing | `POST /v1/admin/whatsapp/workspaces/:id/templates/submit` | Same service as `POST /v1/whatsapp/templates/submit`. |
| Sync all expiring | Not in this track | A button that loops every workspace will hit Meta’s rate limit. Do not add it. |

Audit `whatsapp.templates_sync` and `whatsapp.templates_submit` with the workspace id and the count of rows touched.

## Webhook inbox

`WebhookEvent` is not a tenant table. `provider` is `whatsapp` or `paddle`. Status is `pending`, `processing`, `done`, `failed`, `dead`. Dedupe is `dedupeKey`. The worker is queue `webhook-ingest-v2`. Retry today is `WebhookInbox.retry`: status back to `pending`, then `enqueue`. The current admin page is `apps/admin/src/app/webhooks/page.tsx` and it lists unresolved rows only.

Route: `/(console)/whatsapp/webhooks`. `GET /v1/admin/webhooks`.

Filters: provider, status, workspace id, `q` against `dedupeKey` and `lastError` (max 80). Date range on `receivedAt`. Default is unresolved (`pending`, `failed`, `dead`), which matches the page you have. A chip includes `done`.

Columns: time, provider, status, attempts, workspace id, lane, last error, next attempt. Payload is behind a disclosure and only for `whatsapp.write` or owner. Payload can contain a phone. Opening it writes `PiiAccessLog` with `targetType = webhook`. The default list does not include `payload`.

Replay is the existing retry. `POST /v1/admin/webhooks/:id/retry`. Audit `webhook.retry`, which already exists. Refusing to retry a `done` row: 409 `not_retryable`. Retry of a `paddle` row stays available but the UI labels it “Replay Paddle event” so you do not treat it as a dropped WhatsApp message. The self-serve plan called that out. Keep the label.

Dead-letter: status `dead` after the worker gives up. There is no separate table. A filter is enough. Do not add a “delete event” button. The row is the history.

Bulk retry of every `dead` row is not in this track. One row at a time.

## Checklist

- [ ] The numbers list returns no `accessTokenEnc`.
- [ ] Refresh persists `qualityRating` from a fixture Graph payload and does not call Graph in the unit test (injected client).
- [ ] Template submit failure on one name still returns that name’s error.
- [ ] Webhook list default matches today’s unresolved set.
- [ ] Retrying a `done` row does not enqueue.
- [ ] Paddle and WhatsApp rows are distinguishable in the table.
