# 10. System and communications

Whether the process is up, and what Sabbaq has sent to brokerages. Brokerage WhatsApp traffic stays on the WhatsApp and support screens.

## Health

Route: `/(console)/system`. `GET /v1/admin/system/health`. Each check has a 2-second budget and returns `up`, `down`, or `skipped`. One down check does not fail the others.

| Check | How |
|---|---|
| API | The handler is running, so this one is `up` if you got JSON. |
| Dashboard | HTTP GET `${APP_ORIGIN}/api/health` or the dashboard health route if it exists. If the only signal is the public login page, GET that URL and accept 200. Do not follow redirects to a different host. |
| Site | GET `https://getsabbaq.com/en` and accept 200. |
| Database | `SELECT 1` on the Prisma connection. |
| pg-boss | The boss handle from `WebhookJobs` answers. Queue names `webhook-ingest-v2`, `scheduler-tick`, `knowledge-ingest`, `viewing-reminder`, and later `admin-rollup`. |
| R2 | Head a fixed key prefix using `apps/api/src/object-store.ts`. Skipped when the R2 env is unset. |
| Resend | Skipped unless `RESEND_API_KEY` is set. Do not send a message. A GET of the Resend domains endpoint is enough, or `skipped` with “key set” if you do not want the dependency. Prefer skipped-with-key-present over a live call that can mark the page red because Resend is slow. |
| Turnstile | `signupOpen` inputs: site key and secret present or not. Do not call siteverify. |
| Paddle | `paddleConfig` has api key and webhook secret, boolean only. |
| Meta | `META_APP_ID` present. Do not call Graph on this page. |
| OpenAI | Key present, boolean. Gemini: key present and `geminiUsable`. |

Deploy version: `GET /v1/admin/system/version` returns `GIT_SHA` and `GIT_REF` from the environment Coolify already injects when you set them. If they are unset, the card says “SHA not set” rather than reading `.git` inside the container. Show the API SHA. The admin app shows its own SHA from `NEXT_PUBLIC_GIT_SHA` baked at build, which is public and not a secret.

## Queues, cron, backups

Queue page: `/(console)/system/queues`. Depth, oldest job age, and last error string if pg-boss exposes it. Retry one job by id: `POST /v1/admin/system/jobs/:id/retry` (`system.write`). This uses the pg-boss API. You do not `UPDATE "pgboss".job` by hand. The product deploy note already says that. Audit `system.job_retry`.

Cron: the scheduler tick is about every 15 seconds when `SCHEDULER_ENABLED` is not `false`. The card shows that flag, the last tick time (store it on a **NEW** `SchedulerHeartbeat` row the tick already can update: `id` fixed `scheduler`, `beatAt`), and the last `admin-rollup` success time.

Backups are not a table in this repo. The knowledge docs mention a backup bucket that is separate from R2 knowledge objects. **NEW** `BackupAttestation`: `id`, `kind` (`backup` or `restore_test`), `ranAt`, `note` (max 200), `authorEmail`. You record that a backup exists and that you restored it. The page does not take a dump. Audit `system.backup_attested`. A restore test older than 90 days is an overview alert.

## Env viewer

Route: `/(console)/system/env`. `GET /v1/admin/system/env` (`system.read`).

Returns a fixed allowlist of names, not `process.env` dumped whole. For each name: set or not. Secret names (`KEY`, `SECRET`, `PASSWORD`, `TOKEN`, `DATABASE_URL`) show set or not and, for non-secret URLs, the origin only. `owner` may see the last 4 characters of a price id. Nobody sees a full secret. The handler’s test is a snapshot of the JSON with a fake `ADMIN_API_KEY` in the environment proving the value is absent.

`system.write` is not allowed to change env. Changing env is a Coolify edit and a redeploy.

## Rate limits and errors

`GET /v1/admin/system/limits` returns the 50 `RateLimitCounter` keys with the highest count in the current windows, key prefix only (`login:ip`, `login:email`, `admin-login`, signup keys). The key suffix is hashed in the response (first 8 hex of SHA-256) so you can see a hot IP without pasting the IP into the admin database logs twice. Owner can pass `?raw=1` to see the IP. That request writes `PiiAccessLog`.

Errors: there is no Sentry SDK in this repo. The card is a link list you configure with `LOG_TAIL_URL` (optional). When unset, the card says logs are in Coolify for the API service. Do not add a Sentry dependency in this track. A later track can.

## Mail log and templates

`MailLog` is one row per workspace and kind: `welcome`, `trial_3d`, `trial_1d`, `golive`. It is the claim that stops a double send. It does not store the rendered body.

Route: `/(console)/comms`. `GET /v1/admin/mail`. Columns: workspace, kind, created. Filter by kind and workspace.

Preview: the functions in `apps/api/src/mailer.ts` and `apps/api/src/lifecycle-mail.ts` that build the subject and HTML. `GET /v1/admin/mail/preview?kind=&locale=` renders with a fixture brokerage name and no real recipient. Locale is `en` or `ar` because the mail is bilingual. The admin chrome around the preview stays English. The iframe is the mail.

Resend of a lifecycle mail is not a button. `MailLog`’s unique key would block it, and a second welcome is not an ops task. The weekly report resend is in [11-settings-and-security.md](11-settings-and-security.md) because it is a report, not this claim row.

## Broadcast and maintenance

**NEW** `Announcement`: `id`, `body` (max 280), `locale` (`en`, `ar`, or `all`), `startsAt`, `endsAt`, `createdBy`, `createdAt`. The brokerage shell in `apps/web/src/components/shell.tsx` loads `GET /v1/announcements` (session, not admin) and shows a banner when one is active. One active banner. Creating a second that overlaps returns 409. Audit `comms.announce`.

Maintenance mode is `PlatformSetting` `maintenance.dashboard` = `on` plus a short message. When on, `apps/web` middleware redirects every page except `/login` and `/health` to a maintenance route. Admin and the API stay up. You can still suspend a workspace. Audit `flag.set`. `kill.write` is the right permission: this is a kill switch for the dashboard UI, not a feature flag an ops login should flip on a Friday by accident. Use `kill.write`.

`kill.sends`, `kill.llm`, and `kill.checkout` are edited from the overview and repeated as status chips on this system page.

## Checklist

- [ ] Health returns partial JSON when the site check times out.
- [ ] Env JSON for a test process does not contain the raw `DATABASE_URL`.
- [ ] Job retry goes through pg-boss and writes an audit row.
- [ ] Mail preview does not insert `MailLog`.
- [ ] Overlapping announcements are rejected.
- [ ] Maintenance mode does not block `admin.getsabbaq.com`.
