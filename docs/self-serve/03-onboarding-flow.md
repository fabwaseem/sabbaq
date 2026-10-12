# 03. Onboarding wizard

After signup the owner lands in a wizard. They can leave and come back. When they finish, the dashboard shows a checklist instead of an empty inbox with no explanation.

The wizard is **NEW**. The fields it writes are mostly columns and endpoints that already exist. This doc lists both, step by step.

Premium here means: one task per screen, the brokerage’s name in the header, EN/AR with RTL, errors next to the field that failed, and no dead ends. It does not mean a new visual language. Use the components already in `apps/web` (`btnPrimary`, `inputClass`, `labelClass` from `apps/web/src/components/ui.ts`, the shell, and `sb-locale`).

## Progress

**NEW** `OnboardingState`, one row per workspace:

| Column | Notes |
|---|---|
| `workspaceId` | Primary key, FK, cascade delete |
| `currentStep` | `profile`, `team`, `listings`, `knowledge`, `whatsapp`, `billing`, `golive` |
| `completed` | JSON string array of step ids |
| `skipped` | JSON string array. A skip is explicit. |
| `updatedAt` | |

Draft values live on `Workspace`, `Agent`, and `Listing`, not in a second JSON blob. Refresh reads the models. `OnboardingState` only remembers which step you are on.

**NEW** routes:

| Method and path | Who |
|---|---|
| `GET /v1/onboarding` | Any member. Returns the state, plus a computed checklist. |
| `PUT /v1/onboarding` | Owner or manager. Body `{ currentStep }` must be a known id. |
| `POST /v1/onboarding/:step/complete` | Owner or manager. Runs that step’s validation. 400 with field errors if it fails. |
| `POST /v1/onboarding/:step/skip` | Owner only, and only for steps marked skippable below. |

Pages live under `apps/web/src/app/(desk)/onboarding/[step]/page.tsx`. The desk layout already requires a session in product mode.

A progress bar shows 7 segments. Completed, current, and later steps are visually distinct. Later steps are reachable so a user can jump back. Completing a later step does not mark earlier required steps done.

After `golive` is completed, `/` (the inbox) renders a checklist card above the lead list until every required item is done or skipped. The card links to the step that is still open.

## Analytics

**NEW** `AnalyticsEvent` (append-only, no PII):

| Column | Notes |
|---|---|
| `workspaceId` | |
| `name` | See the list below |
| `step` | Nullable |
| `properties` | JSON. Counts and codes only. No names, phones, emails, or message text. |
| `createdAt` | |

Emit with a helper that swallows errors. A failed insert must not fail the request. Names:

- `onboarding_step_viewed`
- `onboarding_step_completed`
- `onboarding_step_skipped`
- `onboarding_step_failed` (properties: `code` only)
- `onboarding_golive_blocked` (properties: `missing` step ids)

Fire `viewed` once per page load, `completed` from the API so the client cannot fake it.

## Shared UX states

Every step has:

- **Empty.** First visit. Short line on what this step is for, then the form. No blank card.
- **Saving.** Disable the primary button, keep the typed values.
- **Saved.** Inline confirmation, then the next step. Do not use a modal.
- **Validation error.** Field-level message in the active locale. The API returns `{ code, field }`.
- **Server error.** The form stays filled. Retry button. No stack traces.
- **Offline / 5xx on load.** The shell’s existing error pattern. Offer retry.

EN/AR: `copy()` in `apps/web/src/lib/i18n.ts`. `dir` follows `sb-locale`. Phone numbers, licence numbers, URLs, and CSV previews are `dir="ltr"`.

## Step 1. Brokerage profile

**Screen.** Legal name, brand name, RERA/ORN, areas, languages, weekly hours, holidays, timezone, logo.

**Fields**

| Field | Required | Stored | Validation |
|---|---|---|---|
| Legal name | Yes | `Workspace.name` | 2–120 characters. Already written by `createWorkspace` and `updateSettings` (`patch.name`). |
| Brand name | Yes | `Workspace.brandName` | 2–120. This is what the assistant says. `updateSettings` maps `brokerageName` onto `brandName`. |
| RERA / ORN licence | Yes to complete, skippable with a warning | **NEW** `Workspace.licenceNumber` | 4–20 digits after stripping spaces. Store the digits only. Do not pretend to verify it with RERA in v1. |
| Areas served | At least one before go-live | `Workspace.areas` JSON | Same shape as `packages/core/src/areas.ts` (`WorkspaceArea`: name, Arabic name, slug). Reuse `parseAreas` on the settings patch. `updateSettings` already throws “Add at least one area before going live”. |
| Languages | At least one | `Workspace.languages` | Subset of `en` and `ar`. Default `["en", "ar"]`. |
| Office hours | Yes | `Workspace.businessHours` | `BusinessHours` in `packages/core/src/slots.ts`. Default from `createWorkspace`: Sun–Thu 09:00–18:00, Fri closed, Sat 10:00–16:00. Each day is `{ open, close }` or `null`. `open < close`, `HH:mm`. |
| Holidays | No | `Workspace.closedDates` and `isAfterHours` were added in #42. Shape: `{ dates?: string[], ramadan?: { from, to, open, close } }`. | UI and validation. Dates are `YYYY-MM-DD`. `generateViewingSlots` skips those dates, including Ramadan hours, in this viewing-flow change, not #42. |
| Timezone | Yes, fixed | `Workspace.timezone` | Show `Asia/Dubai` and do not offer another zone in v1. The column already defaults to it. |
| Logo | No | **NEW** `Workspace.logoKey` | PNG, JPEG, or WebP, max 1 MB. Store the object key, not the bytes, in the same R2 bucket as knowledge files ([06-ai-knowledge-base-rag.md](06-ai-knowledge-base-rag.md)). If R2 is not ready, this field stays disabled and is not a blocker. |

**API.** `PUT /v1/settings` with the existing patch, plus the new keys once the columns exist. Do not invent a parallel profile endpoint.

**Empty.** Areas list is empty. Offer a few Dubai community chips (the names already in `DEMO_AREAS`) as shortcuts, not as silent defaults. The user adds them.

**Error.** Invalid hours, duplicate area slug, logo too large.

**Analytics.** `onboarding_step_completed` with `step: "profile"`.

**Skip.** Not skippable. Brand name and legal name exist from workspace creation, but the step is not complete until an area and a licence number (or an explicit “I will add the licence before go-live” flag, **NEW** `licenceDeferred: boolean`) are saved. Go-live still blocks on a missing licence.

## Step 2. Team

**Screen.** Agent list, CSV upload, routing summary, manager, approver, SLA minutes.

**Fields per agent**

| Field | Required | Stored | Notes |
|---|---|---|---|
| Name | Yes | `Agent.name` | |
| Phone | Yes | `Agent.phone` | E.164. `planAgentImport` already requires `^\+[1-9]\d{7,14}$`. |
| Languages | Yes | `Agent.languages` | `en` and/or `ar` |
| Areas | Yes | `Agent.areas` | Must be a subset of workspace areas, or `*` for any (`ANY_AREA` in `areas.ts`). |
| Specialities | No | **NEW** `Agent.specialities` `String[]` | Free tags: `off-plan`, `ready`, `rent`, `luxury`. Not used by `pickAgent` until you add a rule. Store them now so the wizard does not grow a second time. |
| Gender | No | `Agent.gender` | Already optional on create. |
| BRN | No | `Agent.brn` | Already on the model and in the settings form. |
| Fallback | One per workspace | `Agent.isFallback` | Already a column. |
| Max open leads | No | `Agent.maxOpenLeads` | Already a column. |
| Working hours | No | `Agent.workingHours` | Already JSON. Blank means the workspace hours. |

**Routing.** There is no routing-rules table. `pickAgent` uses areas, languages, fallback, max open leads, and working hours. The screen explains that in one paragraph and links to the agent row that is the fallback. Do not build a rule builder.

**Manager and approver.** `Workspace.managerName`, `managerPhone`, `approverName`, `approverPhone`. Phones go through `normalizePhone`. SLA is `Workspace.slaMinutes` (0.1 to 1440). Default 5. The settings form already edits these.

**CSV.** Already implemented.

- Template columns from `planAgentImport`: `name`, `phone` (or `whatsapp`), `languages`, `areas` (or `communities`), optional `gender`, `active`, `brn`.
- `POST /v1/agents/import?mode=dry-run` then `mode=apply` with `{ csv, confirm: true }`.
- Show the plan: `toCreate`, `toUpdate`, and row errors (`row`, `field`, `message`).

**Manual add.** `POST /v1/agents` and `PATCH /v1/agents/:id` already exist.

**API.** No new agent endpoint. `POST /v1/onboarding/team/complete` checks: at least one active agent, a fallback, manager phone, approver phone (approver may equal manager).

**Empty.** “Add yourself as the first agent” fills name from the user email’s local part only as a placeholder they must replace, and leaves the phone blank.

**Error.** Duplicate phone in the file, area that is not on the workspace, missing header row.

**Skip.** Not skippable. WhatsApp routing needs a human.

**Plan limits.** Completing the step is allowed over the plan cap, but adding another agent above the cap returns 402 with `code: "plan_limit"` once billing exists. Before billing, cap at the Starter number (5) during the trial. See [05-billing-paddle.md](05-billing-paddle.md).

## Step 3. Listings

**Screen.** Four sources. One is enough.

| Source | Status | API |
|---|---|---|
| CSV upload | Exists | `GET /v1/listings/template` returns `LISTING_TEMPLATE_CSV`. `POST /v1/listings/import?mode=dry-run\|apply&strategy=upsert\|replace`. |
| Google Sheet | Exists as a CSV URL | `POST /v1/listings/import-url` with `{ url }`. The URL must pass `checkedAddress` in `apps/api/src/safe-url.ts` (HTTPS, no private IPs). Document that the sheet is published as CSV. OAuth to Google is **NEW** and not in this track. |
| Property Finder / Bayut / Dubizzle XML | **NEW** | `Workspace.listingFeedUrl` plus a pg-boss job. Do not invent the XML schema. Accept a URL, fetch via `safe-url`, and if the body is not a recognised feed, store status `error` and show “Send us a sample”. A recognised feed maps into the same `Listing` upsert as CSV. Schedule every 6 hours. |
| Manual add | **NEW** | `POST /v1/listings` and `PATCH /v1/listings/:id`. Same columns as `ListingCsvRow`. |

**Fields** (CSV header today): `ref`, `title`, `community`, `building`, `purpose` (`sale` or `rent`), `bedrooms`, `bathrooms`, `sizeSqft`, `priceAed`, `furnishing`, `description`, `active`.

**NEW** `Listing.permitNumber` (string, nullable) and `Listing.permitExpiresOn` (date, nullable). Add the columns to the CSV template as `permitNumber` and `permitExpiresOn`. Import does not reject a missing permit. A missing or expired permit flags the row in the dry-run report. The assistant must not describe that listing (guard in [06-ai-knowledge-base-rag.md](06-ai-knowledge-base-rag.md)). Go-live does not require every row to have a permit; it requires that the owner has seen the count of rows missing one.

**Empty.** Explain that without listings the assistant can still qualify and hand off, and cannot quote a price.

**Error.** Row errors from `planListingImport` (`ListingCsvError`). URL blocked by `SafeUrlError`. File over 5 MB rejected before parse.

**Skip.** Skippable. Record `skipped: ["listings"]`. The checklist shows “No listings. The assistant will not quote prices.”

**Analytics.** `completed` with `properties: { rows, missingPermits }` (counts only).

## Step 4. AI knowledge

This step collects what retrieval will use. The pipeline is specified in [06-ai-knowledge-base-rag.md](06-ai-knowledge-base-rag.md). The wizard can ship against `Workspace.faqs` before pgvector exists, then write the same answers into `KnowledgeSource` once that table exists.

**Screens, in order, on one page with anchors:**

1. **FAQ builder.** Rows of question, answer EN, answer AR. Today this is `Workspace.faqs` JSON, edited in `settings-form.tsx`, matched by `matchFaq` (`packages/core/src/faq.ts`). Keep that write path. When knowledge tables exist, saving an FAQ also upserts a source of kind `faq`.
2. **Website URL.** **NEW.** One HTTPS URL on the brokerage’s own domain. Crawl rules are in doc 06. Cap the page count by plan.
3. **Files.** **NEW.** PDF or DOCX, brochures and payment plans. Upload to R2. Status `queued` until the job finishes.
4. **Tone and persona.** Map onto columns that exist: `greetingEn`, `greetingAr`, `agentHint`. **NEW** `Workspace.tone` enum: `formal`, `warm`, `brief`. **NEW** `Workspace.doNotSay` string array (max 20 items, 80 characters each). These are appended to the system prompt in `apps/api/src/llm-prompt.ts`. They are not a free-form prompt the client fully controls.
5. **Arabic and English style.** Languages from step 1. A short note: replies follow the lead’s language (`resolveReplyLanguage` in `packages/core/src/conversation-language.ts`). No extra field unless `tone` needs a per-language variant. v1 is one tone for both.
6. **Handoff triggers.** Show the built-in ones from `classifyGuardrail` (`packages/core/src/guardrails.ts`): human request, negotiation, legal, mortgage advice, off-topic, and the bare `AGENT` / `وكيل` keyword. `complaintKeywords` on the workspace is already editable. Do not let the client turn the built-in guards off.
7. **Test playground.** **NEW** panel, not the lead simulator. The simulator (`/simulator`, `POST /v1/simulator/inbound`) runs the engine as a fake lead and is still useful. The playground calls **NEW** `POST /v1/playground/turn` with `{ text, language }` and returns the draft, the tool calls, and the chunk ids. It does not create a `Conversation` and does not send WhatsApp. Saving a turn into the eval set is a button that copies the redacted case into a fixture file path you commit by hand; it does not write to production knowledge.

**Empty.** Three example FAQ rows they can edit (service charge, viewing, “are you a bot”). Mark them as examples and do not save until the user clicks save.

**Error.** Crawl SSRF block, file type rejected, empty FAQ answer.

**Skip.** Skippable only if at least one listing exists or the user confirms “hand off anything you cannot answer from listings”. Store that confirmation on `OnboardingState.skipped`.

**Complete when.** At least one FAQ is saved, or a file/URL source is `ready`, or the hand-off confirmation is stored.

## Step 5. WhatsApp

Full behaviour is [04-whatsapp-connect.md](04-whatsapp-connect.md). The wizard step is a thin UI over the current client.

**Screen.** Pre-checks, then two buttons: “Use my WhatsApp Business app number” (`launch("coexistence")`) and “Use a new number” (`launch("new")`). Both already exist on `useEmbeddedSignup`.

**Pre-checks (copy only, not API checks):** the user is an admin of the Meta business portfolio, two-step verification is off (the API returns this when register fails with PIN 133005 or 133006), and Meta’s payment method is on the WhatsApp account.

**API.** Existing:

- `GET /v1/whatsapp/signup` → `{ available, appId, configId, apiVersion }` from `OnboardingService.publicConfig`.
- `POST /v1/whatsapp/signup` with `{ code, phoneNumberId, wabaId, businessId }`.
- `GET /v1/whatsapp/connection` for status.
- `POST /v1/whatsapp/disconnect`.
- `POST /v1/whatsapp/templates/submit` and `POST /v1/whatsapp/templates/sync`.

**Empty.** Not connected. Explain that the number stays in their Meta account.

**Error.** Map the exceptions `complete` already throws: missing config, code exchange failed, number owned by another workspace, PIN mismatch, subscribe failed. Show Meta’s message only after `redactTokens`.

**Skip.** Not skippable for go-live. The step can be left incomplete while they do listings. `golive` blocks on it.

**Complete when.** `ConnectionStatus.connected` is true and `tokenStatus` is `ok` or `expiring`.

## Step 6. Plan and billing

Full behaviour is [05-billing-paddle.md](05-billing-paddle.md).

**Screen.** Three cards (Starter, Growth, Scale) using the same numbers as `apps/site/src/lib/plans.ts`. Enterprise is “Talk to us” and links to the existing demo form, not to checkout. Monthly and annual toggle. Annual is 10 months for 12. Founding line if spots remain.

The billing step is choosing Starter, Growth, or Scale and adding a card. The first 7 days are not charged.

**Empty.** No subscription. Trial not started.

**Error.** Paddle overlay closed, payment failed, webhook not yet received. The screen polls `GET /v1/billing` for 30 seconds after checkout success and then tells them to refresh. It does not assume the redirect means the webhook landed.

**Skip.** Not skippable. Starting the trial marks it complete. Checkout is optional until they want to leave shadow mode.

## Step 7. Go live

**Screen.** Checklist, then one button: “Start shadow mode”. A second button, “Reply without approval”, stays disabled with the reason under it.

Shadow is the default `createWorkspace` already writes. This step records that the owner has reviewed the checklist and sets **NEW** `Workspace.onboardingCompletedAt`. It sets `liveSince` only when they pass the live gate.

`updateSettings` already refuses to clear areas while leaving shadow or while setting `liveSince`. Extend that function so `shadowMode: false` is rejected unless the live checklist passes. The client toggle in `shell.tsx` (`toggleShadow`) must show the API error instead of failing silently.

### Checklist of what blocks going live

Live means `shadowMode === false` and `liveSince` is set. All of these are required:

| Blocker | How you know |
|---|---|
| Email not verified | `User.emailVerifiedAt` is null |
| Terms and DPA not accepted | `termsAcceptedAt` or `dpaAcceptedAt` is null |
| No area | `areas` is empty (already enforced) |
| Licence missing and not deferred | `licenceNumber` empty and `licenceDeferred` false. Deferred still blocks live, not shadow. |
| No agent, no fallback, no manager phone, no approver phone | Team step rules |
| WhatsApp not connected, or token `invalid` or `missing` | `tokenHealth` in `packages/core/src/token-expiry.ts` |
| No payment method on our side | `billingStatus` is not `active`. Trial and past-due stay in shadow. |
| Plan does not allow another number | Only when they connected more numbers than the plan. Trial allows 1. |

These are warnings, not blockers, for shadow or for live:

- Display name still in Meta review (`verifiedName` empty). Confirm with a real test send before promising this in the UI. See doc 04.
- Templates not `APPROVED` yet. In-window replies do not need them. Outside the 24-hour window, `serviceWindowIsOpen` is false and a template is required (`packages/core/src/service-window.ts`). Warn, do not block shadow. Lead export, `ConsentEvent`, the 24-hour window, templates v2, and the weekly report are already in the repo (#35–#42). The wizard adds the remaining screens and checks.
- Listings skipped, or permits missing. The assistant must not invent prices either way.
- Knowledge base empty. Handoff carries those leads.
- Logo missing.

**Empty.** Checklist with every row in the unknown state, then a load.

**Error.** Button stays disabled. Each failing row links to its step.

**Analytics.** `onboarding_golive_blocked` when they press the live button and it fails. `onboarding_step_completed` with `step: "golive"` and `properties: { mode: "shadow" | "live" }`.

## After the wizard

The inbox checklist reads `GET /v1/onboarding` and hides itself when `onboardingCompletedAt` is set and no computed blocker remains. It does not hide warnings.

People who were created by the superadmin invite (no `OnboardingState` row) see the checklist in a “review your setup” form, not a forced wizard. Create the `OnboardingState` row lazily on first GET, with every step that already has data marked completed (areas present → profile complete, agents present → team complete, connection present → whatsapp complete).

## Checklist

- [ ] Refresh on each step returns to that step with the saved fields.
- [ ] Owner can jump back without losing later data.
- [ ] Agent role cannot open the wizard’s save buttons (403).
- [ ] CSV dry-run shows row errors and does not write.
- [ ] Going live with no area returns the existing 400.
- [ ] Going live during the trial returns 403 `billing_required` even if they PATCH `shadowMode: false`.
- [ ] Shadow start works with listings skipped and one FAQ saved.
- [ ] EN and AR: progress labels, field errors, and RTL layout. LTR for phones and licence numbers.
- [ ] Analytics rows contain no phone, email, or message text.
