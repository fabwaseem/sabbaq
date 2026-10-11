# Onboard a brokerage

Use this on the call. The brokerage owner walks the wizard at `https://app.getsabbaq.com`. You do the Meta, keys, and payment items in [Only Waseem](#only-waseem) before they sit down, and the invoice plan when they are ready to leave shadow.

The owner signs up at `/signup` and confirms email. `/welcome` is next: brokerage name, an optional brand name, the workspace address, and acceptance of the Terms, Privacy Policy, and DPA. The wizard then starts at `/onboarding/profile`. Later visits resume the open step. An invited agent is not sent through this wizard.

## Before the call

- Production env in the table below is set. Token storage needs `ENCRYPTION_KEY_V2` and `ENCRYPTION_SALT_V2`.
- `META_APP_ID`, `WHATSAPP_APP_SECRET`, and `META_ES_CONFIG_ID` are set. Manual connect does not need the config id.
- The Sabbaq Meta app allows `https://app.getsabbaq.com` as a domain and as the OAuth redirect for Embedded Signup. See [Only Waseem](#only-waseem).
- You can sign in to `admin.getsabbaq.com` and the desk.
- Resend can send (`RESEND_API_KEY`, `EMAIL_FROM`, `APP_ORIGIN`) if they will invite agents.
- The EU knowledge bucket is reachable (`R2_JURISDICTION=eu` plus the R2 keys).
- Portal email is on if they use Property Finder, Bayut, or Dubizzle (`INBOUND_EMAIL_ENABLED=true`, `INBOUND_EMAIL_SECRET`).

## What the brokerage brings

- A person who is an admin of the brokerage's Meta Business Manager.
- A display name for the WhatsApp business profile.
- A phone number that is not on the WhatsApp consumer app, or a number that will stay on the WhatsApp Business app (2.24.17 or newer) via coexistence. A consumer-app number cannot be connected until it is removed from that app.
- Trade licence number, the areas they cover, one fallback agent, the manager's mobile, and the approver's mobile.
- Optional: a PDF, a page URL, or notes for the knowledge base.

## Owner steps

The wizard is profile, team, listings, knowledge, WhatsApp, plan, go live. Listings and knowledge are the only steps the owner can skip.

1. **Brokerage profile.** Legal name, brand name (what the assistant says), at least one area, and a licence number or an explicit “add it before go live”. Timezone stays `Asia/Dubai`. Logo upload is coming soon. A “No logo” row is not something to fix.
2. **Team.** At least one active agent, one fallback, the manager's phone, and the approver's phone. The approver may be the manager. Agents can be typed in or imported from CSV (dry-run, then apply). **Invite a login** on this step sends a desk login as Agent (email, and an optional WhatsApp number for handoff alerts). That is separate from the roster row. **SLA defaults to 5 minutes** (`slaMinutes`, schema default 5). The team step can change it (0.1 to 1440). A new workspace keeps 5 unless the platform setting `sla.minutes` says otherwise.
3. **Listings (optional).** CSV, a published Google Sheet CSV URL, a portal feed URL, or one listing by hand. Skip is allowed. With no listings the assistant can still qualify and hand off, and it will not quote a price. A missing permit is a warning, not a blocker.
4. **AI knowledge (optional).** FAQ rows, a PDF or DOCX, a site URL, tone, and phrases never to say. Files go to the EU R2 bucket when `R2_JURISDICTION=eu`. Skip is allowed. With no listings, skip asks the owner to confirm that unanswered questions are handed to a person. A failed upload stays on `error` (`uploads_unavailable`, `upload_failed`, `ingest_failed`).
5. **WhatsApp.** Embedded Signup on this step, or the same buttons in Settings. “Yes, keep using the app” is coexistence. “No, use a new number” is Cloud API only. The number stays in their Meta account. The step is done when the token is `ok` or `expiring`. If Embedded Signup is not available, the screen says to ask Sabbaq, and you connect the number from admin. See [Only Waseem](#only-waseem).
6. **Plan.** The owner presses **Start shadow trial**. No card. While the founding window is open the headline is the **30-day founding trial**: no agent cap, 1 WhatsApp number, and 100 lead conversations (soft). The button starts that founding trial. It is not a 14-day trial with a 5-agent cap. After the window closes, the headline is the 14-day shadow trial (up to 5 agents). Paddle checkout stays off until `BILLING_CHECKOUT_ENABLED=true`, so a paid plan today is the invoice plan you set in admin. Starting the trial, or an invoice plan you already set, completes this step.
7. **Go live.** **Start shadow mode** when the shadow checklist is green. The assistant drafts; the approver sends. **Go live** stays off until billing is `active`. A trial is not enough. Audit action for the admin switch: `workspace.live`. That switch also clears a billing suspension (`shadowForced`).

After shadow starts, the inbox checklist hides once every required step is closed. Warnings stay visible.

## Trial caps

Pressing Start shadow trial sets `plan` to `trial` and `billingStatus` to `trialing`, forces shadow, and runs once. An ended trial cannot be restarted from the desk (admin can extend a running trial by 1–30 days).

While the founding window is open, that press also marks the workspace founding. The window is the first 10 founding workspaces, or until 31 Dec 2026 in Dubai, whichever comes first. Admin can still **Mark founding** or **Clear founding**.

| | Standard | Founding |
| --- | --- | --- |
| Length | 14 days | 30 days |
| Agents | 5 | No cap |
| WhatsApp numbers | 1 | 1 |
| Lead conversations | 100, soft | 100, soft |

Soft means replies continue past 100, nothing is billed, and there is no overage. The owner sees a desk notice and one email at 100%. Adding an agent or a number over the cap returns `plan_limit`.

After the trial ends, drafts keep working for 7 days, then the trial is canceled. Live sending still needs billing `active`.

## Invoice plan until Paddle

In admin, on the workspace: choose `starter`, `growth`, `scale`, or `enterprise`, set a paid-until date in the future, and press **Set invoice plan**. That marks billing `active` through that date. It does not change a Paddle price. Audit action: `workspace.plan`.

Paid caps after that: Starter 5 agents / 1 number / 300 conversations, Growth 20 / 1 / 1,000, Scale no agent cap / 3 / 3,000. Enterprise is custom and stays invoiced. Conversation overage applies only on a paid plan.

The owner's “Choose a plan” button does nothing useful until Paddle is switched on. Do not tell them to pay by card today.

## Meta template status

Submit runs when Embedded Signup finishes, from **Submit templates** on the WhatsApp step or in Settings, or from admin **Submit templates**. Admin **Sync templates** reads Meta's status after review. Submit is idempotent.

Each row is `PENDING`, `APPROVED`, `REJECTED`, or `ERROR`. A rejection is stored on that row; the others still submit. The screen counts how many of the default set are `APPROVED`.

Default names, English and Arabic: `lead_assigned_v1`, `sla_alert_v1`, `viewing_confirmed_v1`, `lead_assigned_v2`, `sla_alert_v2`, `viewing_confirmed_v2`, `lead_followup_v2`, `viewing_reminder_v2`, `portal_lead_intro_v1`.

Templates are not a shadow or go-live blocker. Replies inside the 24-hour window do not need one. A reply after 24 hours of silence does. Most reviews finish in under a day. You cannot approve a template inside Sabbaq. Approval is Meta's. You can resubmit after a rejection and sync the status.

## Agent invites

**People** and **Settings → WhatsApp** are reachable only after WhatsApp is connected and shadow has started. Until then the owner stays in the wizard. On the team step, **Invite a login** already sends an Agent login.

From **People**, the invite role defaults to Agent. If it shows Manager, switch it to Agent before sending. Add a WhatsApp number in E.164 for handoff alerts. Resend sends the mail. The agent opens `/invite/…`, sets a password or continues with Google, and lands in the desk. Google must use the same email as the invite. They are not sent through owner onboarding. If mail is not configured, the screen shows the invite link.

## Go-live checklist

Shadow needs every row. A deferred licence is enough for shadow. A started trial counts as billing for shadow.

Live needs the same rows, a real licence number, and billing `active`.

- Email verified
- Terms and data agreement accepted
- At least one area
- Trade licence on file (deferred is enough for shadow only)
- An active agent and a fallback agent
- Manager phone and approver phone
- WhatsApp connected, token `ok` or `expiring`
- Billing started for shadow; billing `active` for live

Listings, permits, and knowledge are warnings, not blockers. Logo upload is coming soon. Ignore a “No logo” row. Do not treat it as something to fix.

## Portal email

Portal leads arrive by email, not the Property Finder API. In Settings the owner turns portal email on and copies `leads+<slug>-<token>@in.getsabbaq.com`, then forwards each portal's lead mail to that address. The first WhatsApp reply uses an approved template (`portal_lead_intro_v1`).

## Only Waseem

The owner cannot do these. Do them before the call where you can.

1. **Meta app domains and OAuth redirect.** In the Sabbaq app, allow `https://app.getsabbaq.com` and set the Embedded Signup OAuth redirect to that origin. Without this, the Facebook popup on the WhatsApp step will not finish. Also confirm the app is a Tech Provider with advanced access for `whatsapp_business_management`, `whatsapp_business_messaging`, and `business_management`, and that `META_ES_CONFIG_ID` is the v4 Embedded Signup configuration id.
2. **Connect the real WhatsApp number.** If Embedded Signup is not approved or the popup fails, on the admin workspace page paste the WABA id, phone number id, and a system-user token (**Connect manually**). The token is checked with `debug_token`, encrypted, and is not shown again. Audit action: `whatsapp.manual_connect` stores the ids only. A number already on the consumer WhatsApp app has to be removed there first. Coexistence needs WhatsApp Business app 2.24.17 or newer.
3. **Templates.** Submit from admin if the owner cannot, then **Sync templates** after Meta reviews. A `REJECTED` or `ERROR` row shows Meta's reason. Fix that template in Meta and submit again. You do not approve templates yourself.
4. **Keys and payments.** Production secrets (`ENCRYPTION_KEY_V2`, `ENCRYPTION_SALT_V2`, `META_APP_ID`, `WHATSAPP_APP_SECRET`, `META_ES_CONFIG_ID`, `WHATSAPP_VERIFY_TOKEN`, `PUBLIC_WEBHOOK_BASE_URL`, Resend, R2). Paid access today is **Set invoice plan** with a future paid-until date. Leave `BILLING_CHECKOUT_ENABLED` unset until Paddle prices and the seller account are ready. Webhook: `PUBLIC_WEBHOOK_BASE_URL` pointing at the API, verify token `WHATSAPP_VERIFY_TOKEN`. On connect, Sabbaq subscribes the WABA.

## Env

These names are already in `.env.example`. Set them in production.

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
| `BILLING_CHECKOUT_ENABLED` | Leave unset. Paddle checkout stays closed |

## Troubleshooting

| What you see | What to do |
| --- | --- |
| Facebook script blocked, or Embedded Signup never opens | Desk CSP must allow `https://connect.facebook.net` (script), `https://www.facebook.com` and `https://web.facebook.com` (frames), `https://graph.facebook.com` (connect), and the Facebook SDK config fetch. Domains and the OAuth redirect must include `https://app.getsabbaq.com`. |
| “Ask Sabbaq to connect your number” | `META_ES_CONFIG_ID` is missing. Use admin manual connect. |
| Signup finished without a phone id | Coexistence often returns only the WABA id. Sabbaq lists `/{waba}/phone_numbers`. If that list is empty, add the number in WhatsApp Manager and connect again. |
| `pin_mismatch` | Two-step verification was set outside Sabbaq. Turn it off in WhatsApp Manager, then connect again. |
| `subscribe_failed` | The token cannot subscribe the WABA. Check Tech Provider status and `whatsapp_business_management`. |
| Template `REJECTED` or `ERROR` | The row's error is the Meta reason. Fix that template; the others still submit. Sync status after Meta reviews. |
| `encryption_required` | Set `ENCRYPTION_KEY_V2` and `ENCRYPTION_SALT_V2` before connecting in product mode. |
| `uploads_unavailable` / `upload_failed` / `ingest_failed` | R2 keys or `R2_JURISDICTION=eu`. The knowledge row stays on `error` with that code. |
| `plan_limit` on an agent or a second number | Standard trial is 5 agents and 1 number. Founding trial has no agent cap and still 1 number. A second number needs Scale after an invoice plan. |
| `plan_limit` on knowledge | Trial caps (including a founding trial): 10 sources, 500 passages, 20 file pages, 20 crawled pages. Paid plans are larger: Starter 25 / 2,000 / 80 / 40, Growth 50 / 8,000 / 200 / 80, Scale 100 / 20,000 / 400 / 150, Enterprise 200 / 50,000 / 800 / 300. Every plan can still upload, crawl, and add notes. These caps are not on the pricing page. |
| Knowledge status `partial` | The crawl kept the first passages under the plan cap. The row's message is kept, total, and the cap. The ingest did not fail. A later plan upgrade can recrawl it. |
| Agent landed in owner onboarding | Their membership role is not `agent`. Re-invite as Agent. Google must use the same email as the invite. |
| Go live says billing is required | The trial stays in shadow. Set the invoice plan with a future paid-until date so `billingStatus` is `active`. |
