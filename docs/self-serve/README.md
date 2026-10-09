# Self-serve: from superadmin setup to a brokerage that goes live alone

*Written 9 Oct 2026 for Waseem. Docs only. Prices follow the approved pricing note of 9 Oct 2026 (Starter AED 790, Growth AED 1,490, Scale AED 2,990). Where the older product roadmap still quotes AED 990 / 2,990 / 4,990, ignore those figures.*

This folder is the build plan for one change: a brokerage signs up on its own, creates its workspace, picks a plan, finishes a premium onboarding that collects everything the assistant needs, connects WhatsApp, and is in shadow mode at the end.

You are building it. These notes name the files, models, and functions that already exist, and they mark anything that does not exist yet as **NEW**.

## What already exists

The product is not a green field. The pieces below are on `main` and this track reuses them.

| Area | Where it lives |
|---|---|
| Tenancy | `Workspace` in `apps/api/prisma/schema.prisma`. `workspaceId` on tenant tables. Prisma scope in `apps/api/src/workspace-scope.ts` (`withWorkspace`, `withSystemScope`). |
| Auth | Email + password (`bcrypt`) in `DeskService.loginUser`. Signed cookie `awwal_session` (`apps/web/src/lib/session.ts`, `apps/api/src/signed-session.ts`). `User.sessionVersion` revocation. Invite and reset tokens in `AuthToken` (`apps/api/src/auth.service.ts`). |
| Roles | `canPerform` in `packages/core/src/access.ts`. Stored roles are `owner` and `manager`. `User.superadmin` is a flag, not a role. |
| WhatsApp | Embedded Signup v4 in `apps/web/src/lib/use-embedded-signup.ts` and `OnboardingService.complete` (`apps/api/src/onboarding.ts`). One `WhatsAppConnection` per workspace (`workspaceId` is unique). |
| Webhooks | `WebhookEvent` plus pg-boss (`apps/api/src/webhook-inbox.ts`, `apps/api/src/webhook-jobs.ts`). Routing by `phone_number_id` in `DeskService.routeWebhook`. |
| Token storage | AES-256-GCM. New ciphertext is `v2:` when `ENCRYPTION_KEY_V2` is set (`apps/api/src/crypto.service.ts`). |
| Dashboard | `apps/web`. Inbox, conversations, settings, users, costs, simulator. Superadmin screens at `/admin`. |
| Admin app | `apps/admin` at `admin.getsabbaq.com`. Cloudflare Access. Demo-request desk only. |
| Site | `apps/site`. EN/AR pricing at `/[locale]/pricing` (`apps/site/src/lib/plans.ts`). Privacy and terms are stubs. |
| Engine | `packages/core`: qualification, guardrails, routing, slots, FAQ match, five LLM tools. |

## What does not exist yet

All of the following are **NEW**:

- Public signup, email verification, magic link, Google sign-in.
- A `Membership` row, so one person can belong to more than one workspace.
- `OnboardingState`, the wizard, and the checklist dashboard.
- Billing columns on `Workspace` (`plan`, `billingStatus`, `paidUntil`) and any Paddle code.
- Knowledge-base tables, pgvector, file crawl, and a test playground that shows sources.
- More than one WhatsApp number per workspace.
- Listing permit number, brokerage logo, RERA/ORN, holidays, agent specialities.
- An audit log for “open this workspace”.

## End-to-end journey

```mermaid
flowchart TD
  site["getsabbaq.com pricing or trial CTA"] --> signup["app.getsabbaq.com/signup"]
  signup --> verify["Email verified"]
  verify --> workspace["Workspace created, owner membership"]
  workspace --> wizard["Onboarding wizard"]
  wizard --> profile["1 Brokerage profile"]
  profile --> team["2 Team and routing"]
  team --> listings["3 Listings"]
  listings --> knowledge["4 AI knowledge"]
  knowledge --> whatsapp["5 WhatsApp connect"]
  whatsapp --> billing["6 Plan and trial"]
  billing --> golive["7 Go live in shadow"]
  golive --> desk["Dashboard checklist, inbox in shadow"]
```

The marketing site stays `apps/site`. The product stays `apps/web` on `app.getsabbaq.com`. Signup is a route on the product app, not a new site page. The site CTA only links across.

`DeskService.createWorkspace` already creates a workspace with `shadowMode: true`, `timezone: "Asia/Dubai"`, and `languages: ["en", "ar"]`. Self-serve uses that same create path after the owner exists, instead of `POST /v1/admin/workspaces`.

## Phase order and dependencies

Build in this order. Later phases assume the earlier ones. Details and PR-sized tasks are in [07-implementation-plan.md](07-implementation-plan.md).

| Milestone | What it unlocks | Depends on |
|---|---|---|
| M1 Auth and signup | A stranger can create an account and a workspace | Resend already wired (`apps/api/src/mailer.ts`). Cloudflare Turnstile and a Google OAuth client are **[WASEEM-ACTION]**. |
| M2 Onboarding core | Profile, team, listings, persona, saved progress | M1. Reuses settings, agents, and CSV import. |
| M3 Knowledge base | Answers from the brokerage’s own documents, with sources | M2 for the wizard step. pgvector on the product Postgres. Can start schema work in parallel with late M2. |
| M4 WhatsApp connect | The wizard finishes Embedded Signup on the new workspace | M1. Meta allowed domains for `app.getsabbaq.com` are **[WASEEM-ACTION]**. Code for signup already exists. |
| M5 Paddle billing | Trial, checkout, webhooks, limits, dunning | M1. Paddle seller approval is **[WASEEM-ACTION]** and needs a public pricing page (done), plus real terms, privacy, and a refund policy (not done). |
| M6 Go-live and polish | Checklist, EN/AR, emails, an internal brokerage that finishes alone | M2, M4, and the trial half of M5. Full RAG can follow the first shadow draft. |

M4 does not require M3. A brokerage can go to shadow on listings CSV + FAQ JSON (`Workspace.faqs`) before retrieval exists. M5’s card checkout can land after the first shadow draft. Do not turn `shadowMode` off for a self-serve workspace until a paid plan is active.

## Definition of done: ready to go after onboarding

“Ready” means **shadow mode**, not unsupervised sending. `createWorkspace` already sets `shadowMode: true`. The assistant drafts; a person approves with `POST /v1/conversations/:id/approve` before anything is sent.

An internal tester who has never seen the database can do all of this with no superadmin and no SQL:

1. Sign up with email and password, or a magic link, and prove the email.
2. Create one workspace and land as its owner.
3. Finish or explicitly skip each wizard step. Progress survives a refresh (`OnboardingState`, **NEW**).
4. Save a brokerage profile: brand name, at least one area, languages, hours, timezone `Asia/Dubai`.
5. Add at least one agent (phone, languages, areas) or confirm the owner is the fallback contact. Set manager and approver phones.
6. Import at least one listing, or explicitly continue with no inventory. The assistant must not invent a listing either way (`search_listings` only reads `Listing` rows).
7. Connect WhatsApp: a `WhatsAppConnection` row, token health `ok` or `expiring`, app subscribed, webhook resolves `phone_number_id` to this workspace (`DeskService.routeWebhook`).
8. Start the 14-day shadow trial without a Sabbaq card. Meta’s own payment method on the WABA is still required by Meta, not by us.
9. See a checklist on the dashboard. Every blocker is named. Nothing is a blank screen.
10. Send a simulator or playground message and see a draft that does not include a price or availability absent from the listing row.

**Live** (the assistant sends without approval) is a second gate. It stays closed during the trial. It opens only when every item in the go-live checklist in [03-onboarding-flow.md](03-onboarding-flow.md) is true, including `billingStatus = active`.

Record the clock time from signup to first shadow draft. There is no baseline yet. The target to aim at is under 60 minutes for a brokerage that already has a CSV and a WhatsApp Business number.

## Docs in this folder

| Doc | Read it for |
|---|---|
| [01-admin-vs-app-separation.md](01-admin-vs-app-separation.md) | Moving superadmin screens out of `app.getsabbaq.com/admin` |
| [02-auth-and-signup.md](02-auth-and-signup.md) | Accounts, verification, invites, sessions, isolation |
| [03-onboarding-flow.md](03-onboarding-flow.md) | The wizard, field by field |
| [04-whatsapp-connect.md](04-whatsapp-connect.md) | Embedded Signup, templates, tokens, multiple numbers |
| [05-billing-paddle.md](05-billing-paddle.md) | Paddle, trial, founding price, limits, dunning |
| [06-ai-knowledge-base-rag.md](06-ai-knowledge-base-rag.md) | pgvector, ingestion, guardrails, evals |
| [07-implementation-plan.md](07-implementation-plan.md) | Ordered tasks, sizes, timeline, risks |

## Rules for the build

- Additive migrations until a later task says otherwise. Never drop `User.workspaceId` in the same migration that adds `Membership`.
- Product mode (`productMode()` in `packages/core/src/product-mode.ts`) is the only mode that matters for self-serve. Demo mode keeps trusting its current headers. Do not change demo behaviour in these PRs.
- Authorisation stays on the API. Hiding a nav link is not access control. `permissionFor` in `apps/api/src/product-auth.ts` and `canPerform` are the gates.
- Prices in the UI come from `apps/site/src/lib/plans.ts`. Do not invent a second price table.
- EN and AR ship together. The dashboard already switches with the `sb-locale` cookie and sets `dir` on `<html>` (`apps/web/src/components/preferences.tsx`, `apps/web/src/app/layout.tsx`).
