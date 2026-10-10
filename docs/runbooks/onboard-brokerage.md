# Onboard a brokerage

A first brokerage can be connected in under an hour once the Meta app and the production env are ready. Do the Meta work before the call. On the call, set the plan, connect the number, submit templates, and leave the workspace in shadow.

## Pre-call checklist

Confirm these before you sit down with the brokerage:

- Production env from the table below is set. Token storage needs `ENCRYPTION_KEY_V2` and `ENCRYPTION_SALT_V2`.
- `META_APP_ID` and `WHATSAPP_APP_SECRET` are set. Embedded Signup also needs `META_ES_CONFIG_ID`. Manual connect does not.
- The Sabbaq Meta app is a Tech Provider, with advanced access for `whatsapp_business_management`, `whatsapp_business_messaging`, and `business_management`. See [What Waseem does in Meta](#what-waseem-does-in-meta).
- You can sign in to `admin.getsabbaq.com` and the desk.
- Resend can send (`RESEND_API_KEY`, `EMAIL_FROM`, `APP_ORIGIN`) if the owner will invite agents.
- The EU knowledge bucket is reachable (`R2_JURISDICTION=eu` plus the R2 keys).
- Portal email is on if they use Property Finder, Bayut, or Dubizzle (`INBOUND_EMAIL_ENABLED=true`, `INBOUND_EMAIL_SECRET`).

## What the brokerage brings

- A person who is an admin of the brokerage's Meta Business Manager.
- A display name for the WhatsApp business profile.
- A phone number that is either not registered on the WhatsApp consumer app or the WhatsApp Business app, or a number that will stay on the WhatsApp Business app (version 2.24.17 or newer) via coexistence. A number already on the consumer WhatsApp app cannot be connected until it is removed from that app.
- Their trade licence number, the areas they cover, one fallback agent, the manager's mobile, and the approver's mobile.
- Optional: a PDF, a page URL, or notes for the knowledge base.

## Steps

1. In admin, open the workspace. Set an invoice plan (`starter`, `growth`, `scale`, or `enterprise`) and a paid-until date. That marks billing `active` through that date. It does not change a Paddle price. Audit action: `workspace.plan`.
2. Leave the workspace in shadow for the first day. Go live is a separate button and stays refused until billing is `active`.
3. In the desk, the owner finishes profile, team, and (if they have them) listings and knowledge.
   - Knowledge: upload a PDF, paste text, or add a URL. Files go to the EU R2 bucket when `R2_JURISDICTION=eu`. A failed upload shows `error` with a code such as `uploads_unavailable`, `upload_failed`, or `ingest_failed`.
4. Connect WhatsApp.
   - Embedded Signup (onboarding step 5, or Settings → WhatsApp): "Connect, keeping the app" for coexistence, or "Connect a new number" for Cloud API only. The desk CSP allows `connect.facebook.net`, the Facebook login frames, and `graph.facebook.com`.
   - If Embedded Signup is not approved yet: on the admin workspace page, paste the WABA id, phone number id, and a system-user token. The token is checked with `debug_token`, encrypted, and is not shown again. Audit action: `whatsapp.manual_connect` stores the ids only.
5. Submit default templates (the button on the WhatsApp step, in Settings, or admin "Sync templates" after submit). This includes `portal_lead_intro_v1`, follow-ups, `sla_alert_v1`, and `viewing_reminder_v2`. Submit is idempotent. Each template is `PENDING`, `APPROVED`, `REJECTED`, or `ERROR`. A rejection is stored on that row and the others still submit.
6. Wait for Meta to approve the templates. Most reviews finish in under a day. Replies after 24 hours of silence need an approved template.
7. Invite agents from People. Role Agent, plus their WhatsApp number in E.164 for handoff alerts. They get a Resend mail, open `/invite/…`, set a password or continue with Google, and land in the desk as an agent. They are not sent through owner onboarding.
8. First day stays in shadow. The assistant drafts; a person approves before anything is sent.
9. Go live when the checklist below is green. Admin → Go live, or the owner’s go-live step. Audit action: `workspace.live`. This clears a billing suspension (`shadowForced`) as well as `shadowMode`.

## Go-live checklist

Live sending needs every row:

- Email verified
- Terms accepted
- At least one area
- Trade licence on file
- An active agent and a fallback agent
- Manager phone and approver phone
- WhatsApp connected, token healthy
- Billing `active` (the invoice plan satisfies this)

Shadow can start earlier. Listings, permits, knowledge, and a logo are warnings, not blockers.

## Portal email (Property Finder, Bayut, Dubizzle)

Portal leads arrive by email, not the Property Finder API. In the desk, turn portal email on and copy the workspace address. It looks like `leads+<slug>-<token>@in.getsabbaq.com`. In each portal, forward the lead notification to that address. The inbound worker must be deployed with `INBOUND_EMAIL_ENABLED` and `INBOUND_EMAIL_SECRET`.

## What Waseem does in Meta

Embedded Signup will not complete until the Sabbaq app is approved.

1. Meta for Developers → the Sabbaq app → become a Tech Provider (or confirm the app already is).
2. App Review → advanced access for:
   - `whatsapp_business_management`
   - `whatsapp_business_messaging`
   - `business_management`
3. Facebook Login for Business → create an Embedded Signup configuration (v4; the older v2 flow is retired). Copy its configuration id into `META_ES_CONFIG_ID`.
4. Put the app id in `META_APP_ID` and the app secret in `WHATSAPP_APP_SECRET`. That secret is the OAuth `client_secret`. There is no separate `META_APP_SECRET`.
5. Webhook: `PUBLIC_WEBHOOK_BASE_URL` pointing at the API, verify token `WHATSAPP_VERIFY_TOKEN`. On connect, Sabbaq subscribes the WABA (`subscribed_apps`, including coexistence fields) and can override the callback per workspace.
6. Until review is approved, use admin manual connect with a system-user token from the brokerage's Business Manager.

## Env

These names are already in `.env.example`. Set them in production; leave them blank in the example.

| Name | Needed for |
| --- | --- |
| `META_APP_ID` | Code exchange, `debug_token`, manual connect |
| `META_ES_CONFIG_ID` | Embedded Signup only |
| `WHATSAPP_APP_SECRET` | App secret / `client_secret`, webhook signature, `debug_token` |
| `WHATSAPP_VERIFY_TOKEN` | Webhook verify and callback override |
| `WHATSAPP_GRAPH_VERSION` | Graph version (default `v21.0`) |
| `PUBLIC_WEBHOOK_BASE_URL` | Per-workspace callback override |
| `ENCRYPTION_KEY_V2`, `ENCRYPTION_SALT_V2` | Encrypt tokens in product mode. Keep `DATA_ENCRYPTION_KEY` as well |
| `RESEND_API_KEY`, `EMAIL_FROM`, `APP_ORIGIN` | Invite mail |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google on the invite page. `GOOGLE_REDIRECT_URI` optional; default is `{APP_ORIGIN}/auth/google/callback` |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_JURISDICTION=eu` | Knowledge files in the EU bucket |
| `INBOUND_EMAIL_ENABLED`, `INBOUND_EMAIL_SECRET` | Portal lead forwarding |

## Troubleshooting

| What you see | What to do |
| --- | --- |
| Facebook script blocked on Settings or onboarding | Desk CSP must allow `https://connect.facebook.net` (script), `https://www.facebook.com` and `https://web.facebook.com` (frames), and `https://graph.facebook.com` (connect). |
| Signup finished without a phone id | Coexistence often returns only the WABA id. Sabbaq lists `/{waba}/phone_numbers`. If that list is empty, add the number in WhatsApp Manager and connect again. |
| `pin_mismatch` | Two-step verification was set outside Sabbaq. Turn it off in WhatsApp Manager, then connect again. |
| `subscribe_failed` | The token cannot subscribe the WABA. Check Tech Provider status and `whatsapp_business_management`. |
| Template `REJECTED` or `ERROR` | The row's error is the Meta reason. Fix that template; the others still submit. Sync status after Meta reviews. |
| `encryption_required` | Set `ENCRYPTION_KEY_V2` and `ENCRYPTION_SALT_V2` before connecting in product mode. |
| `uploads_unavailable` / `upload_failed` / `ingest_failed` | R2 keys or `R2_JURISDICTION=eu`. The knowledge row stays on `error` with that code. |
| Agent landed in owner onboarding | Their membership role is not `agent`. Re-invite as Agent. Google must use the same email as the invite; a different Google email does not spend the link. |
| Go live says billing is required | Set the invoice plan with a future paid-until date so `billingStatus` is `active`. Trial and past due stay in shadow. |
