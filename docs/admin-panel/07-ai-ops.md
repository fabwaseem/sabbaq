# 07. AI and LLM ops

The assistant’s provider is chosen in `apps/api/src/llm.ts`. `LLM_PROVIDER` may be `openai`, `gemini`, or blank. In product mode Gemini runs only when `LLM_GEMINI_DISCLOSED=true` (`geminiUsable` in `apps/api/src/llm-gate.ts`). Otherwise a set `GEMINI_API_KEY` logs a warning and is not used. Models default to `gpt-4.1-mini` and `gemini-3.5-flash-lite` for replies (`loadConfig`). A circuit breaker (`LlmCircuit`, 3 failures, 60 seconds) is process-local.

Per-workspace caps are `Workspace.llmMonthlyCapUsd`, set from `PLAN_LIMITS` (trial 10, Starter 25, Growth 60, Scale 150, enterprise null). The send path stops drafting when the month’s `CostEvent` sum reaches the cap.

None of this is editable from a page. Env and columns are. This doc is the page.

## Model config

Route: `/(console)/ai`. Two blocks.

Global, read from `loadConfig()` and the flag table. Shown as the effective provider (`openai`, `gemini`, or `off`), the reply and extract model names, whether Gemini is disclosed, whether the circuit is open, and whether `kill.llm` is on. You do not edit env from here. A link goes to the masked env viewer.

**NEW** `Workspace.llmProvider` and `Workspace.llmReplyModel`, both nullable. Null means “use the process default”. Allowed providers: `openai`, `gemini`, `off`. Allowed model strings are the ones already in config, plus an explicit `default`. Anything else is 400. Setting `gemini` on a workspace while `geminiUsable()` is false returns 409 `gemini_not_disclosed`. The LLM picker consults the workspace override after the process default and before the kill switch. Kill switch still forces `off`.

`PUT /v1/admin/ai/workspaces/:id` (`ai.write`). Audit `ai.config` with provider and model, not prompts.

A global default override that survives a restart is a `FeatureFlag`-style row, not an env edit. **NEW** `PlatformSetting` key `llm.provider` and `llm.reply_model`. Empty means env. The process reads it per request (one indexed lookup), not only at boot. `kill.llm` still wins.

## Prompts, persona, guardrails, FAQ

Persona fields already on `Workspace`: `tone`, `doNotSay`, `faqs`, `greetingEn`, `greetingAr`, `disclosureEn`, `disclosureAr`, `optOutEn`, `optOutAr`. The prompt is built in `apps/api/src/llm-prompt.ts`. Guardrails are code: `classifyGuardrail` in `packages/core/src/guardrails.ts` and `packages/core/src/reply-guards.ts`. They are not a table, and the onboarding note says they are not toggleable. Keep that.

The AI page lists the built-in guard names as read-only text generated from the same module the tests import. If you cannot import that list without executing a model, duplicate the names as a const array next to the classifier and test that the array matches. Do not scrape comments.

**NEW** `PromptVersion`: `id`, `workspaceId` nullable (null means the global note), `kind` (`persona` or `note`), `body`, `createdBy`, `createdAt`. Saving persona from this screen writes a version row and then updates the workspace columns. You can read old versions. You cannot silently overwrite. Restore copies an old body forward as a new version. Audit `ai.prompt`. `body` is not copied into `AuditEvent.meta`.

FAQ: the workspace `faqs` JSON, pretty-printed, editable by `ai.write` through the same validator `updateSettings` uses. This does not replace the brokerage settings page. It is how you fix a stuck pilot without view-as write.

## Evals and reply quality

CI runs `packages/core/test/eval-set.ts` and `packages/core/test/knowledge-eval-set.ts` with no network (`pnpm --filter @sabbaq/core test`). Results are not stored.

**NEW** `EvalRun`: `id`, `suite` (`reply` or `knowledge`), `gitSha`, `passed`, `failed`, `total`, `createdAt`. A nightly job in-process runs the same fixtures the test file exports (no API key) and inserts one row. The page lists the last 30. A failing run is an overview alert. You do not reimplement the cases in the admin app.

Reply-quality review is human. **NEW** `ReplyFlag`: `id`, `messageId`, `workspaceId`, `rating` (`up` or `down`), `note` (max 500), `authorEmail`, `createdAt`. Unique on `(messageId, authorEmail)`. The conversation viewer gets the two buttons for `ai.write`. The review queue is `/(console)/ai/review`: `rating = down`, newest first, link to the conversation. Audit `ai.flag`. The note must not be required to contain the lead’s phone; the server does not try to detect one beyond the existing meta deny list.

## Cost

`GET /v1/admin/ai/costs?month=YYYY-MM`. Groups `CostEvent` by workspace and by `model`. Month bounds use `Asia/Dubai`, the same helper the weekly report uses (`monthBounds`). Columns: workspace, model, usd, input tokens, output tokens, cap, percent of cap. Sort by usd descending.

The cap edit is `PUT /v1/admin/ai/workspaces/:id/cap` with `{ llmMonthlyCapUsd }`. `ai.write`. Range 0 to 1000. Null clears the cap (enterprise). Audit `ai.cap`. This is an internal cost stop, not a pricing-page number. The screen says that.

Gemini fallback: the config already has `GEMINI_REPLY_FALLBACK_MODEL`. The switch on this page is `PlatformSetting` `llm.fallback` = `on` or `off`. Off means the reply path does not try the fallback model. The code path that already catches a primary failure checks this setting. Audit `flag.set`.

## Knowledge ingest

Queue `knowledge-ingest`. Sources have `status` `queued`, `syncing`, `ready`, `error`, `stale`, plus `attempts`, `nextAttemptAt`, `error`. Retry from the brokerage API is `POST /v1/knowledge/:id/retry`.

Route: `/(console)/ai/ingest`. `GET /v1/admin/ai/ingest` lists sources where status is `queued`, `syncing`, or `error`, across workspaces. Filters: status, workspace. Reprocess is `POST /v1/admin/ai/ingest/:id/reprocess` (`ai.write`), which sets the source back to `queued` and enqueues the same job the brokerage retry uses. Audit `ai.reprocess` with source id and workspace id. Not the document text.

## Checklist

- [ ] Workspace Gemini override is rejected when disclosure is off.
- [ ] `kill.llm` forces provider `off` even when the workspace says `openai`.
- [ ] Prompt restore inserts a new `PromptVersion` and leaves the old row.
- [ ] Eval job inserts a row with the test fixture counts and does not read `OPENAI_API_KEY`.
- [ ] Cost query for a month does not sum other months.
- [ ] Reprocess does not embed inside the HTTP request. It enqueues.
