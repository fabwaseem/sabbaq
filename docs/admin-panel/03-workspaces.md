# 03. Workspaces

One brokerage is one `Workspace`. The list you have today is `DeskService.listWorkspacesUnscoped`: id, slug, name, brand, connected, number count, `tokenHealth`, simulator, plan, billing status, `paidUntil`, `shadowForced`, founding. Create, owner invite, and view-as already have console routes. Everything else on this page is **NEW**.

The detail page is the place you operate a customer. Do not jump to SQL for a plan change, a stuck onboarding step, or a token that is about to expire.

## List

Route: `/(console)/workspaces`. `GET /v1/admin/workspaces` with the shared table query. This path replaces `/v1/admin/console/workspaces` for the new UI. Keep the old path until cutover; both call the same service.

Filters: plan, `billingStatus`, `tokenStatus`, `shadowMode`, `shadowForced`, founding, onboarding step, tag. Sort by `createdAt`, name, `trialEndsAt`, `paidUntil`.

Search matches slug, name, brand name, and workspace id. It does not match a lead’s phone. That search is the support screen.

Columns: brand, slug, plan, billing, trial end or paid-until, numbers, token, shadow, founding, created. A row opens the detail.

Create stays the concierge form: legal name, brand, slug, optional owner email. Same validation as `parseCreateWorkspace`. Same defaults as `createWorkspace` (`shadowMode: true`, `Asia/Dubai`, languages `en` and `ar`). The owner is invited, not given a password you type. `POST /v1/admin/users` on the desk controller stays out of this UI.

## Detail

Route: `/(console)/workspaces/[id]`. `GET /v1/admin/workspaces/:id` returns one document, assembled in `withSystemScope`. Sections are headings on one page, not eleven round trips. A section with no rows says so. It does not disappear.

| Section | Reads | Empty state |
|---|---|---|
| Profile | `name`, `brandName`, `slug`, `licenceNumber`, `licenceDeferred`, `areas`, `timezone`, `languages`, `businessHours`, `closedDates`, logo key (not the bytes) | “No areas” is a warning, because go-live already requires one. |
| Plan and billing | `plan`, `billingStatus`, `paidUntil`, `trialEndsAt`, `paddleCustomerId`, `paddleSubscriptionId`, `paddlePriceId`, `founding`, `priceLockedUntil`, `pastDueSince`, `shadowForced` | “No plan” means the trial was never started. |
| Usage | This month’s distinct leads (the billing meter in `apps/api/src/billing.ts`, `isTest` excluded) against `planLimits`. Agents, numbers, knowledge caps from `TRIAL_KNOWLEDGE_CAPS` when the plan is trial. | |
| Onboarding | `OnboardingState.currentStep`, `completed`, `skipped`, `review`, `onboardingCompletedAt` | A missing row is the pre-wizard case: show “No wizard”, not a crash. |
| WhatsApp | Each `WhatsAppConnection`: label, display number, `phoneNumberId`, `wabaId`, `isPrimary`, `tokenHealth`, `tokenExpiresAt`, `tokenReminderStage`, `connectedAt`. Never `accessTokenEnc`, `pinEnc`, or `systemUserTokenEnc`. | “Not connected.” |
| Templates | `WhatsAppTemplate` name, language, category, status, error | “None submitted.” |
| Roster | `Agent` name, phone, languages, areas, `active`, `isFallback`, `specialities`. Phones follow the masking rule. | |
| Members | `Membership` joined to `User.email`, role, `emailVerifiedAt`, `createdAt`. Superadmin flag shown as a badge, not as a membership role. | |
| Listings | Count active and inactive, `listingFeedUrl`, `listingFeedStatus`, `listingFeedError`, `listingFeedCheckedAt`. First 20 refs. | |
| Knowledge | `KnowledgeSource` kind, title, status, error, `attempts`, `syncedAt`. Not the chunk text. | |
| Persona | `tone`, `doNotSay`, greeting and disclosure presence (the strings, they are not secrets), FAQ count from `faqs` | |
| Settings and flags | `simulatorEnabled`, `webhookOverride`, `agentHint`, feature flags scoped to this workspace | |
| Consent | Count of `ConsentEvent` by action. Not the phone list. A link runs the existing consent export for an owner. | |
| Reports | Last weekly report via `DeskService.weeklyReport` for the latest ISO week. | |
| Costs | `CostEvent` summed this month and all time, by `kind` and `model`. `llmMonthlyCapUsd` next to the month sum. | |
| Timeline | Last 50 `AuditEvent` rows for this `workspaceId`, plus `AnalyticsEvent` names. | |

PII: support and readonly see agent phones and member emails masked (email local-part kept to two characters). Finance sees this page without the roster phones, without consent, and without the weekly report’s lead counts replaced by a billing-only subset. If that split is awkward, finance does not get `workspace.read` on the roster block: the API omits `agents` and `consent` unless the caller has `support.read` or `workspace.write`.

## Actions

Each action is its own route, its own audit action, and its own confirm step when it is hard to undo. The UI posts to the admin server action, which calls the API. Do not call Prisma from `apps/admin`.

| Action | Who | What it changes | Audit action |
|---|---|---|---|
| Suspend | `workspace.write` | Sets `shadowForced` true. Does not clear a `shadowMode` the brokerage set. | `workspace.suspend` |
| Resume | `workspace.write` | Clears `shadowForced` only. | `workspace.resume` |
| Extend trial | `workspace.write` | Moves `trialEndsAt` by 1 to 30 days, only when `billingStatus` is `trialing`. | `workspace.trial_extend` |
| Change plan | `workspace.write` | Sets `plan` and `llmMonthlyCapUsd` from `planLimits`. Does not call Paddle. A note in the UI says the Paddle price is unchanged until finance updates the subscription. | `workspace.plan` |
| Credit or discount | `billing.write` | Inserts `AdminCredit`: workspace, amount USD, reason, actor. The billing page shows it. It does not push a Paddle adjustment by itself. | `billing.credit` |
| Force shadow | `workspace.write` | Same column as suspend. One control, two labels, so you do not get two flags. | `workspace.suspend` |
| Reset onboarding step | `workspace.write` | Sets `OnboardingState.currentStep` and removes that step from `completed`. Does not delete agents or listings. | `workspace.onboarding_reset` |
| Re-run template sync | `whatsapp.write` | Calls the same path as `POST /v1/whatsapp/templates/sync` for that workspace. | `whatsapp.templates_sync` |
| Refresh token reminder | `whatsapp.write` | Clears `tokenReminderStage` so the next scheduler tick can email again. Does not send the email in the request. | `whatsapp.token_reminder_reset` |
| Export | `export.csv` | Workspace JSON of the sections above, plus leads CSV from `exportLeads` and consent CSV from `exportConsent`. Zip built on the API. No tokens. | `workspace.export` |
| Delete | `workspace.delete` | Specified below. | `workspace.delete` |
| Note | `workspace.write` | `AdminNote`: workspace id, body (max 2,000), author email. | `workspace.note` |
| Tag | `workspace.write` | `WorkspaceTag`: workspace id, tag (lowercase, max 32). Unique together. | `workspace.tag` |

**NEW** models `AdminNote`, `WorkspaceTag`, `AdminCredit`. No foreign keys to `Workspace`, matching `AuditEvent`, so a later delete does not have to cascade the operator’s notes away before you have exported them. The delete job copies notes into the audit meta as a count, not the text, and leaves the note rows until the retention task.

### Delete

GDPR-style. Two steps.

1. `POST /v1/admin/workspaces/:id/delete` with body `{ confirmSlug }`. The slug must match. This sets `Workspace.deletedAt` (**NEW**, nullable) and `shadowForced` true. Members can no longer log in (`resolveProductActor` treats `deletedAt` as no workspace). Data is still there.
2. A daily job, 14 days later, anonymises `Conversation.leadName` and `leadPhone`, deletes `Message` bodies, deletes `KnowledgeChunk` text, and clears `*Enc` columns. It does not delete `AuditEvent` or `ConsentEvent`. Consent deletion waits for the retention runner in [11-settings-and-security.md](11-settings-and-security.md).

The UI asks you to type the slug. A second owner is not required. There is no recycle bin view beyond the `deletedAt` list filter.

Cancel within 14 days: `POST /v1/admin/workspaces/:id/delete/cancel` clears `deletedAt`. Audit `workspace.delete_cancel`.

## What you do not build here

- A second inbox. Reply and approve stay on `apps/web`, and view-as cannot press them.
- A Paddle subscription editor. Plan change here is the column. The Paddle screen is [08-billing.md](08-billing.md).
- Listing editors. You can see the feed status. You do not fix a row of inventory from the console in this track.

## Checklist

- [ ] List filters by plan and token status without loading messages.
- [ ] Detail never includes a column whose name ends in `Enc`.
- [ ] Suspend sets `shadowForced` and leaves `shadowMode` as it was.
- [ ] Resume does not clear `shadowMode`.
- [ ] Extend trial rejects a workspace that is `active`.
- [ ] Delete requires the slug and is reversible for 14 days.
- [ ] A support session does not receive the delete route (403).
