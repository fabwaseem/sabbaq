# 04. WhatsApp connect

Embedded Signup already runs. Self-serve puts it in the wizard and removes the one-number-per-workspace limit for Scale. You still have to do a short list of things in Meta’s dashboard. The app is **BanowiApp**, and the Tech Provider verification is already done.

## What the code does today

The browser hook is `useEmbeddedSignup` in `apps/web/src/lib/use-embedded-signup.ts`.

1. It loads `https://connect.facebook.net/en_US/sdk.js` and calls `FB.init` with `META_APP_ID` and `WHATSAPP_GRAPH_VERSION` (default `v21.0` in `apps/api/src/config.ts`).
2. `launch("coexistence" | "new")` calls `FB.login` with `config_id` = `META_ES_CONFIG_ID`, `response_type: "code"`, and `override_default_response_type: true`.
3. Coexistence sets `extras.featureType` to `whatsapp_business_app_onboarding` and `sessionInfoVersion: "3"`. A new number omits `featureType`.
4. The chosen ids arrive as a `postMessage` from `facebook.com` with `type: "WA_EMBEDDED_SIGNUP"` and event `FINISH` (or a name starting with `FINISH`). The payload carries `phone_number_id`, `waba_id`, and `business_id`.
5. `CANCEL` and `ERROR` reject the promise. The authorization code lives about 30 seconds. The caller must `POST /v1/whatsapp/signup` immediately.

`OnboardingService.complete` (`apps/api/src/onboarding.ts`) then:

1. Requires `META_APP_ID`, `META_ES_CONFIG_ID`, and `WHATSAPP_APP_SECRET`.
2. Refuses if `phoneNumberId` or `wabaId` already belongs to another workspace (`assertOwnedByWorkspace`, under `withSystemScope`).
3. Exchanges the code at `GET https://graph.facebook.com/{version}/oauth/access_token` with `client_id`, `client_secret`, and `code`.
4. Reads the profile with `WhatsAppService.verifyNumber` (`display_phone_number`, `verified_name`).
5. Subscribes the app: `WhatsAppService.subscribeAppToWaba` posts to `/{wabaId}/subscribed_apps` with `subscribed_fields` = `COEXISTENCE_FIELDS`: `messages`, `history`, `smb_app_state_sync`, `smb_message_echoes`.
6. If `Workspace.webhookOverride` is true and `PUBLIC_WEBHOOK_BASE_URL` is set, calls `overrideCallback` **after** subscribe. Meta ignores the override if it arrives first. The callback URL is `{PUBLIC_WEBHOOK_BASE_URL}/v1/webhooks/whatsapp/{slug}`.
7. Registers the phone: `POST /{phoneNumberId}/register` with `{ messaging_product: "whatsapp", pin }`. The PIN is a random 6-digit value, or the decrypted existing `pinEnc` on reconnect. It is stored encrypted.
8. Writes `WhatsAppConnection`. `source` is `embedded_signup`. `accessTokenEnc` is `CryptoService.encrypt`.
9. Calls `debugToken` and stores `tokenExpiresAt`, `tokenIsValid`, `tokenScopes`, `tokenCheckedAt`. If `debug_token` fails and no expiry is stored, it falls back to 60 days (`tokenExpiresAt()` in `packages/core/src/token-expiry.ts`).

PIN errors `133005` and `133006` return: turn two-step verification off in WhatsApp Manager, then connect again. `133015` (already registered) is treated as success.

There is no separate “system user token” exchange inside `complete`. The business token from the code exchange is what gets stored. A long-lived system-user token is a second step: `POST /v1/whatsapp/system-token` with the raw token. `setSystemUserToken` runs `debugToken`, rejects it when `isValid` is false, and stores `systemUserTokenEnc` plus `systemUserTokenLast4`. `contextFrom` prefers the system-user token over `accessTokenEnc` when sending.

For self-serve, do not ask the brokerage to paste a system-user token. Prefer a non-expiring token from the Embedded Signup config if Meta’s config `1067739165627832` allows it. If it only issues 60-day tokens, the daily health check and the in-app reconnect are the path. Pasting a token stays a superadmin recovery tool, not a wizard field.

## Webhook routing

`POST /v1/webhooks/whatsapp` and `POST /v1/webhooks/whatsapp/:slug` insert a `WebhookEvent` before they return 200. The worker calls `DeskService.workspaceForWebhook`, which calls `routeWebhook`:

1. Look up `WhatsAppConnection` by `phoneNumberId` (unique).
2. Look up by `wabaId` (unique today).
3. If both match and the workspace ids differ, drop the event.
4. If the phone id is unknown, drop it. Demo mode may still map the env test phone onto the `demo` workspace. Product mode must not.
5. If the URL has a slug, the workspace for that slug must be the one that owns the phone. Otherwise drop.

So the routing key is `phone_number_id`. The slug is a cross-check, not the primary key. Keep that when you allow several numbers.

`WebhookEvent` is not tenant-scoped (`workspace-scope.ts`). `workspaceId` stays null until the worker resolves the phone.

## Coexistence versus a new number

| | Coexistence | New number |
|---|---|---|
| Who the number belongs to | The brokerage’s existing WhatsApp Business app | A number they add in the popup |
| `launch` argument | `"coexistence"` | `"new"` |
| What they keep | The Business app on the same number, plus API traffic | API only |
| Extra webhook fields | The subscribe list already includes history, app-state sync, and message echoes | Same subscribe list. Harmless if Meta sends nothing. |
| When to recommend it | They already talk to leads on that number | They want the assistant on a clean number and will keep the Business app separate |

The wizard asks one question: “Do leads already message this number in the WhatsApp Business app?” Yes → coexistence. No → new number. Do not mention the feature-type string in the UI.

History and echoes are ingested by `DeskService.ingestHistory` and `ingestEcho`. `historyAffectsLiveClocks()` in `packages/core/src/coexistence.ts` is false, so old history must not move `firstReplyAt`. Do not change that in this track.

## Display name and quality

`verifiedName` is stored from `verifyNumber`. An empty name means Meta has not approved the display name yet. Show it on the connection card as “Name under review” when `connected` is true and `verifiedName` is null.

Do not block shadow mode on it. Whether Meta delivers messages during review has to be checked on the test number (**[WASEEM-ACTION]**). Until that check is written down, the UI says “Meta may still be reviewing the display name” and nothing stronger.

Quality rating is not stored. **NEW** optional columns on `WhatsAppConnection`: `qualityRating` (`GREEN`, `YELLOW`, `RED`, or null) and `qualityUpdatedAt`. Fill them from the `phone_number_quality_update` webhook if you subscribe to it. Subscribing is a Meta app setting (**[WASEEM-ACTION]**). v1 can show the last value and do nothing automatic. Do not auto-pause the workspace on `YELLOW`.

## Templates

`DEFAULT_TEMPLATES` in `packages/core/src/templates.ts` is six UTILITY templates, EN and AR, with no variables:

- `lead_assigned_v1` — “A new lead is waiting in the desk.”
- `sla_alert_v1`
- `viewing_confirmed_v1` — “Your viewing is confirmed. The chat has the time.”

`submitDefaultTemplates` posts each one to `/{wabaId}/message_templates` and upserts `WhatsAppTemplate` (`@@unique([workspaceId, name, language])`). Status comes back from Meta (`PENDING` if the body has no status). `approvedTemplate` is true only when status is `APPROVED`.

`templateForOutbound` picks one of those three from the audience and, for viewings, from a regex on the body. Outside the 24-hour window (`serviceWindowIsOpen`, 24h minus a 5-minute safety margin) a free-form send cannot go out.

Self-serve needs two templates the current bodies do not cover. Add them to `DEFAULT_TEMPLATES` and submit them with the existing endpoint. Do not build a template editor.

| Name | Language | Category | Body (variables in Meta’s `{{n}}` form) |
|---|---|---|---|
| `lead_followup_v1` | `en` | UTILITY | `Hi {{1}}, this is {{2}}. You asked about {{3}}. Reply here and we will continue.` |
| `lead_followup_v1` | `ar` | UTILITY | Arabic equivalent, same three variables, reviewed by you before submit. |
| `viewing_reminder_v1` | `en` | UTILITY | `Reminder: your viewing with {{1}} is on {{2}}. Reply if you need to change it.` |
| `viewing_reminder_v1` | `ar` | UTILITY | Arabic equivalent. |

`createMessageTemplate` currently sends a BODY component with the raw string and no example values. Meta rejects variable templates without samples. Extend that function to pass `example.body_text` when the body contains `{{`. That is a small change in `apps/api/src/whatsapp.ts`, not a new submission system.

The wizard calls `POST /v1/whatsapp/templates/submit` once after connect, then `sync` when the user opens the step again. Show each row’s `status`. Pending is a warning, not a failure.

Category stays UTILITY. Do not submit MARKETING templates in this track.

## Token storage

`CryptoService.encrypt` writes `v2:` + AES-256-GCM when `ENCRYPTION_KEY_V2` (32 bytes, base64) and `ENCRYPTION_SALT_V2` (at least 16 bytes, base64) are set. The key is HKDF-SHA256 with info `sabbaq-encryption-v2`. Legacy rows have no prefix and use scrypt with the salt `banowi-static-salt`. Decrypt handles both. Do not change the legacy salt.

Columns that must stay ciphertext: `accessTokenEnc`, `pinEnc`, `systemUserTokenEnc`, and `leadExportSecretEnc`.

Startup logs `LEGACY_ENCRYPTION_WARNING` if v2 is unset. Production must set v2 before a self-serve brokerage connects. Refuse `complete` when `v2Configured()` is false and `productMode()` is true, so a new token cannot be stored in the legacy format.

## Token health

`refreshAllTokens` walks every connection under system scope, claims `tokenHealthDay` (one check per UTC day per row), decrypts the preferred token, and calls `debugToken`.

`tokenHealth` returns `ok`, `expiring` (within 14 days, `TOKEN_WARN_WITHIN_MS`), `expired`, `invalid`, or `missing`. The scheduler is the pg-boss tick (`schedulerEnabled`, about every 15 seconds, one instance). Alerts are suppressed for 24 hours via `tokenAlertedAt`.

The wizard and settings page read `GET /v1/whatsapp/connection` (`ConnectionStatus`: `tokenStatus`, `daysLeft`, `systemUserTokenLast4`, `circuitOpen`, `throttled`).

Self-serve additions, still on that payload:

- A banner in the shell when status is `expiring` or `invalid`, visible to the owner.
- The banner’s button runs Embedded Signup again (`complete` updates the existing row rather than inserting a second one).
- Email to the owner at 14, 7, and 3 days is **NEW** and depends on Resend. One mail per threshold per expiry. Store the last threshold on the connection so the daily job does not repeat it (`tokenReminderStage`, **NEW**, nullable int).

WhatsApp messages to the owner about their own token can wait. Email plus the banner is enough.

## Disconnect, reconnect, failures

`disconnect` decrypts `accessTokenEnc`, calls `unsubscribeAppFromWaba`, and `deleteMany` on the workspace’s connections. Unsubscribe errors are logged and do not block the delete. The local row is gone either way, which is what you want.

Reconnect is `complete` again. It reuses `pinEnc` when the row still exists. After a disconnect the PIN is gone, so register may hit `133005` if Meta kept the old PIN. The error string already tells them to turn two-step verification off. Keep that copy in the wizard.

| Failure | What the user sees | What we store |
|---|---|---|
| Popup cancelled | “Cancelled. Nothing was connected.” | No row |
| Code expired | “The Meta window expired. Try again.” | No row |
| Number on another workspace | “That number is already connected to another workspace.” | No row |
| Subscribe failed | The redacted Meta message | No row (subscribe happens before the write) |
| Override failed | Connection still succeeds. Warning in the log. | Row, `webhookOverride` unchanged |
| PIN mismatch | The two-step-verification instruction | No row if this was the first connect |
| `debug_token` failed | Connected, expiry set to 60 days only when none was stored | Row |
| Token later invalid | Banner, sends stop, drafts still work | `tokenInvalid: true` |
| Disconnect unsubscribe failed | “Disconnected in Sabbaq. Meta may still list the app; remove it in WhatsApp Manager if you still see it.” | Row deleted |

Do not delete the workspace’s conversations on disconnect.

## Test mode

Meta’s test number is for you, not for a customer wizard. Hide it behind `simulatorEnabled` or a superadmin session.

The product webhook must accept that test phone once it is stored as a `WhatsAppConnection` on an internal workspace. `routeWebhook` already does that. The env var `WHATSAPP_PHONE_NUMBER_ID` is a demo-mode fallback only (`acceptsPhoneNumber` returns false in product mode). Do not point production at the env token.

A “Send a test to myself” action on the connection card, **NEW** `POST /v1/whatsapp/test`, sends a session message to the owner’s own mobile only when the service window is open, or the approved `lead_followup_v1` template otherwise. It creates a conversation with `isTest: true` so it does not count as a lead conversation (doc 05).

## Multiple numbers (Scale)

Today, from `apps/api/prisma/schema.prisma`:

```prisma
/// One brokerage (the settings row) owns at most one WABA and one phone number.
model WhatsAppConnection {
  settingsId      Int?       @unique
  workspaceId     String     @unique @default("demo")
  phoneNumberId   String     @unique
  wabaId          String     @unique
```

(`settingsId` still points at the legacy `Settings` row used by demo mode. Leave that unique.)

`workspaceId @unique` is one connection per workspace. `wabaId @unique` is one connection per WABA, so two phones on the same WABA cannot both be stored. `OnboardingService.status` and `context` use `findUnique({ where: { workspaceId } })`.

**NEW** migration, additive then tightening:

1. Add `label` (nullable string, max 40) and `isPrimary` (boolean, default false).
2. Drop the unique constraint on `workspaceId`. Keep an index.
3. Drop the unique constraint on `wabaId`. Keep an index. Two phones often share one WABA.
4. Keep `phoneNumberId` unique. That remains the webhook key.
5. Backfill `isPrimary = true` on the only existing row per workspace.
6. Add a partial unique index in the migration SQL: unique `(workspaceId, label)` where `label` is not null. Prisma’s `@@unique` cannot express the filter. The app also rejects a second blank label.

`complete` inserts a row instead of updating “the” row, unless the same `phoneNumberId` is already on this workspace (reconnect). The first number is `isPrimary`. A second number is rejected unless the plan allows it (trial and Starter and Growth: 1, Scale: 3). Return `403` with `code: "plan_limit"`.

Replace `findUnique({ where: { workspaceId } })` with `findFirst({ where: { workspaceId, isPrimary: true } })` for “the” connection, and `findMany` for the list. `GET /v1/whatsapp/connection` returns `{ numbers: ConnectionStatus[] }`. Keep the old flat shape for one release by also including the primary fields at the top level, so the current settings screen does not break in the same deploy. Remove the flat shape in the next PR.

`disconnect` takes a `phoneNumberId` query. Disconnecting the primary promotes the oldest remaining row. Disconnecting the last row matches today’s delete.

Routing does not change: `routeWebhook` already keys on `phoneNumberId`. After `wabaId` is no longer unique, the `findUnique({ where: { wabaId } })` call must become `findFirst`, and a WABA-only event (no phone id) is ambiguous. Drop WABA-only events when more than one row matches, and log it. Real message webhooks include the phone id.

Per-number routing (sales versus leasing) is out of scope. `label` is a display name only. All numbers share the workspace’s agents and listings.

## What you do in Meta’s dashboard

These are not code:

- [ ] Allowed domains and OAuth redirect include `https://app.getsabbaq.com`.
- [ ] Embedded Signup config used by `META_ES_CONFIG_ID` allows coexistence and new-number, and you know whether the token is non-expiring or 60 days.
- [ ] The app is subscribed at app level far enough that a per-WABA subscribe from `subscribeAppToWaba` actually delivers. The product API’s public URL is `PUBLIC_WEBHOOK_BASE_URL`.
- [ ] A test number completes the popup on `app.getsabbaq.com` in coexistence and in new-number mode.
- [ ] You note whether sends work while the display name is pending.
- [ ] Optional: subscribe the app to `phone_number_quality_update`, `message_template_status_update`, and `account_update`.
- [ ] Template samples for the Arabic bodies are ones you accept before the first customer submit.

Code must not embed the config id that is only in Meta’s UI beyond the env var that already exists.

## Checklist

- [ ] Wizard coexistence and new-number both call `launch` and then `complete`.
- [ ] A number already tied to another workspace is rejected.
- [ ] PIN 133005 shows the two-step-verification instructions.
- [ ] New tokens are `v2:` ciphertext in product mode.
- [ ] `routeWebhook` still resolves by `phone_number_id` after the unique-index change.
- [ ] A second number on Scale is stored. A second number on Starter returns `plan_limit`.
- [ ] Disconnect of one number leaves the other primary.
- [ ] Templates submit, including the two new names, and a missing sample does not 500 in a loop.
- [ ] Test sends are `isTest: true`.
- [ ] Cancel and error states do not create a row.

## [WASEEM-ACTION]

Everything in the Meta dashboard list above. Also set `META_APP_ID`, `META_ES_CONFIG_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `PUBLIC_WEBHOOK_BASE_URL`, `ENCRYPTION_KEY_V2`, and `ENCRYPTION_SALT_V2` on the product API if any of them are still missing.
