# 09. Sales and the marketing site

Sales here means Sabbaq’s own pipeline, not a brokerage’s leads. Those are `DemoRequest`. The site is `apps/site`. There is no CMS in this track.

## Demo desk, moved

The current home page of `apps/admin` is the desk: `listDemoDesk` and `updateDemoRequest` in `apps/admin/src/lib/api.ts`, talking to `GET` and `PATCH /v1/admin/demo-desk`. Statuses are `new`, `contacted`, `booked`, `won`, `lost`. Notes are capped at 2,000. The actor email is stored on `updatedBy`.

That API stays. The new page is `/(console)/sales`. It uses the shared table instead of the bespoke pager, and it sends the admin session. Until cutover, the server action may still call the demo-desk routes with the admin key. After cutover, the same handlers sit on `GET` and `PATCH /v1/admin/demo-requests` and the key guard is gone. One implementation, two paths, the old path deleted in the cutover task.

Columns you already return: name, brokerage, WhatsApp, agent band, lead volume, locale, source, page path, UTM, status, notes, created, updated by. WhatsApp on this page is a Sabbaq sales contact, not a brokerage lead. `sales.read` sees the full number. `readonly` sees the last four. Finance does not have `sales.read`.

Filters: status, locale, source, and a `q` across name, brokerage, and WhatsApp (the desk query already does this).

Pipeline stages are the five statuses. Do not add a sixth in the first PR. The board is a grouped table, not a drag-and-drop canvas. Changing status is the same PATCH. Audit **NEW** `sales.status` and `sales.note`. The current PATCH writes `updatedBy` and does not write `AuditEvent`. Add the audit row in the new handler. Keep the PATCH body limited to status and notes.

UTM is the JSON already on the row. Show source, medium, campaign, and content when those keys exist. Do not require a schema. A “by source” count for the last 30 days is a `groupBy` on `source` plus the UTM campaign key. That is the lead-source report for this phase. A richer attribution model is out of scope.

## Trial follow-ups

A follow-up is a workspace in `trialing` whose `trialEndsAt` is inside 7 days, or a demo request in `booked` with no `won` or `lost`. Route: `/(console)/sales/follow-ups`. `GET /v1/admin/sales/follow-ups`.

**NEW** `SalesTask`: `id`, `demoRequestId` nullable, `workspaceId` nullable, `dueOn`, `note`, `doneAt`, `authorEmail`. You add a task from the demo row or the workspace row. It is a reminder for you, not an email to the brokerage. Lifecycle mail (`trial_3d`, `trial_1d`) stays the automatic email. This list is the human list. Completing a task sets `doneAt`. Audit `sales.task`.

## Founding counter

The same `foundingSpotsLeft` number as the billing page, repeated here because the sales conversation needs it. One component, one function. Do not copy the subtraction into the sales page.

## Site

No CMS. The console does not edit pricing copy, legal pages, or FAQ markdown.

Route: `/(console)/site`. Three blocks:

| Block | Behaviour |
|---|---|
| Links | Static list: `https://getsabbaq.com/en/pricing`, `/en/terms`, `/en/privacy`, `/en/refund`, and the `/ar/` twins, plus `https://app.getsabbaq.com/signup`. They are anchors. The page does not fetch them on a timer. |
| Sitemap | `GET /v1/admin/site/sitemap` fetches `https://getsabbaq.com/sitemap.xml` server-side with a 5-second timeout and reports status, URL count, and whether `/en/pricing` is present. Cache the result for 10 minutes in memory. A non-200 is the error state. |
| IndexNow | `POST /v1/admin/site/indexnow` (`system.write`) runs the same request `apps/site/scripts/indexnow.mjs` builds: read the live sitemap, POST the URL list. Move the key out of the script into `INDEXNOW_KEY` on the API as part of this task so the console and the script share one env var. Audit `site.indexnow` with the URL count, not the key. |

The script’s host stays `getsabbaq.com`. Do not point IndexNow at `app.getsabbaq.com` or `admin.getsabbaq.com`.

## Checklist

- [ ] A status change on a demo request still validates `DEMO_STATUSES`.
- [ ] The new handler writes `AuditEvent` and the old desk behaviour (notes max, actor email) stays.
- [ ] Follow-up list includes a trial ending in 6 days and excludes one ending in 8.
- [ ] Sitemap failure renders an error and does not throw away the rest of the page.
- [ ] IndexNow audit meta has no key.

## [WASEEM-ACTION]

- Put the IndexNow key in `INDEXNOW_KEY` on the product API and in the site deploy if the script still runs from CI. Remove the literal from the script in the same PR.
