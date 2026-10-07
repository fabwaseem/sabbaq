# Awwal

WhatsApp-first lead desk for a Dubai brokerage. A lead messages the brokerage number, the assistant replies in Arabic or English (including voice notes), qualifies in a handful of questions, suggests fictional listings, and hands the lead to an agent. A viewing is confirmed only when that agent says so. If nobody picks the lead up inside the SLA, the manager is told.

The same conversation engine drives the built-in phone simulator and the Meta WhatsApp Cloud API. No Meta app and no LLM key are required to run the Loom.

## Architecture

```
apps/web     Next.js dashboard, simulator, and password gate
apps/api     NestJS. Webhook, simulator, inbox, settings
packages/core  Qualification, guardrails, routing, listing match, costs
Postgres     Conversations, messages, listings, agents, cost events
```

Guardrails are code, not prompt text. Price negotiation, legal questions, mortgage advice, a request for a human, and any attempt to confirm a viewing without an agent all hand the lead over immediately. Off-topic chat is refused and pointed back at this brokerage's listings. Listing facts are read from the listings table.

A plain rent budget, including "my budget is X" or ميزانيتي with بالسنة, is stored as about X (±10%). A bare amount or "up to X" stays at about 0.8X up to X.

Replies are written by that state machine so the flow still runs with no `OPENAI_API_KEY` and no `GEMINI_API_KEY`. When a key is set, the active model extracts fields (structured JSON) and may rephrase a reply. The rephrase is kept only if every amount in it already exists on a listing or in the lead's stated budget, and it cannot announce a confirmed viewing. `LLM_PROVIDER=openai|gemini` picks the provider. When that variable is unset, OpenAI is used if `OPENAI_API_KEY` is set, and Gemini otherwise. Reply and extraction run in parallel. Voice notes are transcribed with the active provider when a key and an audio file exist. The simulator can also attach a transcript, which is what the sample voice note uses.

WhatsApp sends go through the Cloud API client ported from Banowi. Simulator traffic is stored and shown on the phones and never calls Meta, even when a token is configured. Cloud API traffic is used only for conversations that arrived on the webhook, and only when a brokerage has connected a number (or the optional env test token is set). Service messages are logged with the Oct 2026 per-message rates (UAE default USD 0.0157) so each thread has a cost estimate. A free-form reply outside the 24-hour service window is stored and not sent.

Prisma ORM 6 is used on purpose. Prisma 8 was still a release candidate with a different contract model when this demo was built.

## Local setup

Node 22 and pnpm 10.

```bash
cp .env.example .env
docker compose up postgres -d          # or any Postgres you already have
pnpm install
pnpm --filter @awwal/core build
pnpm db:migrate
pnpm dev
```

- Dashboard: http://localhost:3000 (password `demo`, unless you changed `DEMO_PASSWORD`)
- API: http://localhost:3001/v1/health

`pnpm dev` builds the core package, then starts the API and the dashboard. The API creates the sample brokerage, three agents, and 15 fictional listings on first boot if the tables are empty.

Full stack in Docker, once Docker is installed:

```bash
cp .env.example .env
docker compose up --build
```

Tests:

```bash
pnpm test
```

Reset the demo from **Settings → Reset demo**, or `POST /v1/admin/reset` with the `x-desk-key` header. Reset deletes conversations and restores listings and agents. The brokerage name, SLA, and shadow-mode switch stay as you set them.

## Environment

See `.env.example`.

| Variable | Role |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `DEMO_PASSWORD` | Dashboard password |
| `SESSION_SECRET` | Signs the session cookie |
| `DESK_INTERNAL_KEY` | Next.js server to API. Not the user password |
| `API_URL` | Where the dashboard proxies `/api/desk/*` |
| `PORT` | API port, default 3001 |
| `WHATSAPP_TOKEN` | Optional test-number token. A connected brokerage token is used instead when present |
| `WHATSAPP_PHONE_NUMBER_ID` | Optional test-number id, used only when no brokerage is connected |
| `WHATSAPP_VERIFY_TOKEN` | The verify token configured on the Tech Provider app webhook |
| `WHATSAPP_APP_SECRET` | App secret of that same app. Webhook posts are rejected without a valid `X-Hub-Signature-256`. Also used to exchange the Embedded Signup code |
| `WHATSAPP_GRAPH_VERSION` | Graph version, default `v21.0` |
| `META_APP_ID` | Tech Provider app id for Embedded Signup v4. Not hardcoded |
| `META_ES_CONFIG_ID` | Facebook Login for Business configuration id (Embedded Signup v4) |
| `DATA_ENCRYPTION_KEY` | Encrypts the brokerage access token and registration PIN at rest |
| `LLM_PROVIDER` | `openai` or `gemini`. Unset uses OpenAI when `OPENAI_API_KEY` is set, otherwise Gemini |
| `OPENAI_API_KEY` | Optional. Blank leaves OpenAI off |
| `OPENAI_REPLY_MODEL` | Default `gpt-4.1-mini` |
| `OPENAI_EXTRACT_MODEL` | Default `gpt-4.1-mini` |
| `OPENAI_TRANSCRIBE_MODEL` | Default `gpt-4o-mini-transcribe` |
| `OPENAI_REPLY_TIMEOUT_MS` | Default `4000` |
| `OPENAI_EXTRACT_TIMEOUT_MS` | Default `3000` |
| `OPENAI_DAILY_TOKEN_CAP` | Optional. Unset means no daily token cap |
| `GEMINI_API_KEY` | Optional. Blank keeps Gemini off |
| `GEMINI_REPLY_MODEL` | Default `gemini-3.5-flash-lite` |
| `GEMINI_EXTRACT_MODEL` | Default `gemini-3.5-flash-lite` |
| `GEMINI_TRANSCRIBE_MODEL` | Default `gemini-3.5-flash` |
| `GEMINI_REPLY_TIMEOUT_MS` | Default `4000` |
| `GEMINI_EXTRACT_TIMEOUT_MS` | Default `3000` |

## Connect WhatsApp

Production uses the existing Tech Provider app on the verified business portfolio. Do not create a new Meta app for a brokerage. Each brokerage connects its own number from **Settings → Connect WhatsApp** (Embedded Signup v4, with coexistence so agents keep the WhatsApp Business app).

1. On the Tech Provider app, confirm the WhatsApp product and an Embedded Signup configuration that targets v4. Copy the app id into `META_APP_ID` and the configuration id into `META_ES_CONFIG_ID`. Copy the app secret into `WHATSAPP_APP_SECRET`.
2. Set `DATA_ENCRYPTION_KEY` to a long random string. The access token and the two-step PIN are encrypted with it before they are stored. One brokerage owns one WABA and one phone number; a number already stored for another brokerage is rejected.
3. Set `WHATSAPP_VERIFY_TOKEN` to the verify token on that app. Expose the API on public HTTPS.
4. In the app's WhatsApp configuration, set the callback URL to `https://<your-api>/v1/webhooks/whatsapp`. Subscribe to `messages`, `history`, `smb_app_state_sync`, and `smb_message_echoes`. The connect flow also asks Meta to subscribe the WABA to those fields.
5. In the dashboard, open **Settings** and choose **Connect WhatsApp**. Meta's popup returns a short-lived code. The API exchanges it, verifies the number, subscribes the WABA, registers the number, and stores the token with an expiry 60 days out.
6. Meta does not refresh that business token. Inside 14 days of expiry, and after it lapses, Settings shows a warning. **Re-authorise WhatsApp** runs Embedded Signup again for the same brokerage and replaces the encrypted token and the expiry. The registration PIN is reused so Meta does not reject a second registration.
7. A message the agent sends from the WhatsApp Business app arrives as `smb_message_echoes`. It is shown in the thread and, if the desk has not already replied or been acknowledged, it sets the first-reply time and stops the SLA. `history` is stored as earlier context and does not move those clocks. `smb_app_state_sync` fills a lead's name from the Business app contacts.
8. Signature checks use the raw body and `WHATSAPP_APP_SECRET`. A missing or wrong signature returns 401.

`WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` remain an optional fallback for Meta's test number. They are used only when no brokerage connection is stored. Simulator leads never use either path.

The assistant stays on property enquiries. Service replies are charged per delivered message after the 1,000 free messages per number per month. Replies prefer one fuller message with buttons or a list.

## Railway

Three services from this repo. Set each service's root directory to the **repository root** (the Dockerfiles copy the pnpm workspace from there).

1. **Postgres.** Add the Railway Postgres plugin. Copy its `DATABASE_URL` onto the API service.
2. **API.** Builder: Dockerfile, path `apps/api/Dockerfile`. Config file `apps/api/railway.json` is a hint. Start command is already in the image: migrate, then `node dist/main.js`. Health check `/v1/health`. Set every variable from `.env.example` except `API_URL`. Generate a public domain.
3. **Web.** Dockerfile `apps/web/Dockerfile`. Set `API_URL` to the API's private Railway URL (`http://api.railway.internal:3001` or the URL Railway shows for private networking), plus `DEMO_PASSWORD`, `SESSION_SECRET`, and the same `DESK_INTERNAL_KEY` as the API. Health check `/login`.

Hobby plan is enough for the demo. Set `OPENAI_DAILY_TOKEN_CAP` on the API service if you want a hard stop, and attach the client's card in Meta Billing Hub before a pilot, so message fees never land on you. `/v1/health` reports the active provider as `llm` (`openai`, `gemini`, or `off`). `gemini` stays a boolean for the Gemini provider.

## Demo runbook

Sign in, open **Settings**, set the brokerage name to `[Brokerage] Leads` (the header updates), and set SLA to **15 sec** if you are recording. Shadow mode stays off for the Loom. Turn it on when you want the "nothing sends until Approve" beat.

The script below is the 90-second Loom. Every line goes through the real engine. The chips on **Phones** send the same text.

| Script | Where | What to do |
|---|---|---|
| 0:00–0:12 Their leak report | **Leak report** | The before column starts at 78 min and 19% unanswered. Edit the inputs live if you have their numbers. |
| 0:12–0:20 Their listing, your reply | **Phones** | Chip **1 · Enquiry**: “Hi, is the 2-bed in Palm Vista Tower, JVC still available?” The reply names the assistant, quotes AED 1,150,000 from the fictional list, and asks buy or rent with buttons. |
| 0:20–0:45 Arabic and a voice note | Lead phone | Tap **Buy**. Chip **3 · Arabic** (`ميزانيتي حوالي مليون ونص`). The next question is Arabic. Chip **4 · Voice note** (cash, this month, to live in). You can also upload an audio file; without an OpenAI or Gemini key, fill the transcript box under the composer. |
| Listings | Lead phone | Two or three JVC sale listings, then three viewing slots. Nothing outside the seed list is invented. |
| 0:45–1:05 Routing and SLA | Agent phone and **Inbox** | Layla Hassan gets the card (JVC + Arabic). The inbox shows the first-reply timer, status, language, fields, and agent. Don't tap Acknowledge. After the SLA (or **Check SLA now** once the window has passed) the manager phone gets the alert. |
| 1:05–1:15 No negotiation, no self-confirmed viewing | Lead phone, then agent phone | Chip **Negotiate 1.1m**. The lead is told the assistant cannot negotiate and the agent is notified. The slot stays unconfirmed. Tap **Confirm viewing** on the agent phone (or the button on the lead in the inbox). Only then does the lead see a confirmed viewing. |
| 1:15–1:30 Pilot | **Pilot terms** | AED 990, 30 days, 5-minute guarantee, reply PILOT. |

15-minute call, in addition to the Loom path:

1. **Leak report.** Type their monthly lead count, no-reply share, and cost per lead. The leakage figure updates.
2. Let them type anything on the lead phone, English or Arabic.
3. **Human**, **Off topic**, and **Mortgage advice** chips show the other guardrails. A legal question such as “Can your lawyer review the SPA contract?” also hands off.
4. Turn **Shadow mode** on, send another enquiry, and approve or edit the draft in the inbox before it appears as sent on the lead phone.
5. **Settings** shows agents, area and language rules, CSV import, and reset.

Sample agents: Layla Hassan (JVC, Dubai Hills, Arabic and English), Omar Farid (Marina, Downtown, both languages), Sara Quinn (Business Bay, Downtown, English only). Arabic plus Downtown routes to Omar. Arabic plus Business Bay falls back to Sara because she covers the area. Unknown area round-robins among agents who speak the lead's language.

Listings are fictional (Palm Vista Tower, Marina Crest Residences, Cedar Court Residences, Bayfront Square, Hills Grove, and the other seed names). Do not replace them with scraped portal copy or real tower names. CSV import is there for a prospect's own export of fields you are allowed to store.

A redeploy of the API renames any seed row whose building still contains "Demo" (same ref; prices and areas stay). To apply it from a machine that has `DATABASE_URL`, build core and run `pnpm --filter @awwal/api exec prisma db seed`, which upserts every seed listing by ref.
