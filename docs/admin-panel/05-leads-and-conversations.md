# 05. Leads and conversations

Support view. A lead is a `Conversation`: unique on `(workspaceId, leadPhone)`, with `leadName`, `status`, language, assignee, and the timestamps `firstInboundAt`, `firstReplyAt`, `handedOffAt`. Messages hang off it. This screen searches across workspaces. The brokerage inbox in `apps/web` stays the place a manager replies from.

## Search

Route: `/(console)/support`. `GET /v1/admin/support/conversations`.

The query is one box. The server classifies it:

| Input | Match |
|---|---|
| Starts with `+` and the rest is digits | `leadPhone` equals the normalised E.164 from `apps/api/src/phone.ts`. |
| Matches a `cuid` shape | `Conversation.id` or `Workspace.id`. |
| Anything else | `leadName` contains, case-insensitive, max 80 characters. |

Always bound the query. A missing `q` returns the 50 most recently updated conversations, not the whole table. Filter chips: workspace, status, channel, `isTest`, has a failed outbound.

Index to add, additive: `Conversation (leadPhone)` and `Conversation (updatedAt)`. The unique `(workspaceId, leadPhone)` does not serve a cross-workspace phone lookup.

## Masking

| Role | Phone | Name | Message body |
|---|---|---|---|
| owner, ops | full | full | full |
| support, readonly | last 4, the rest `•` | full | full |
| finance | omitted | omitted | omitted |

Finance does not have `support.read`. The route is 403 for them.

Unmask is not a toggle that sticks. `support.unmask` callers receive full phones. Each response that included a full phone writes `PiiAccessLog`: actor email, `conversation` or `message`, target id, workspace id, `reason` from a required query param when the caller is unmasking a single conversation. The list endpoint for an owner does not require a reason. Opening one conversation does: the UI asks for a short reason (max 120) and sends it once per open.

`PiiAccessLog` is **NEW**, append-only, not a tenant model. Columns: `id`, `actorEmail`, `workspaceId`, `targetType`, `targetId`, `reason`, `createdAt`. No phone column. The fact that you opened it is the record.

## Conversation viewer

Route: `/(console)/support/[id]`. `GET /v1/admin/support/conversations/:id`.

Header: workspace brand and slug (link to the workspace), status, language, channel, assignee name, `isTest`, `systemThread`, `phoneNumberId`.

Window: `serviceWindowIsOpen` from `packages/core/src/service-window.ts`, computed from `lastInboundAt`. Show open or closed, and the time it closes. Do not reimplement the 24-hour rule in the React file.

Opt-out: latest `ConsentEvent` for that phone and workspace. Show purpose, action, source, time. A withdrawn marketing consent is a badge. You cannot grant consent from this screen.

Messages, oldest first, capped at 200 and paginated after that. For each `Message`: direction, audience, kind, status, time, body. `waMessageId` is shown. `interactive` JSON is shown in a disclosure. `meta` is shown when it is an object.

What `meta` already carries, when the send path set it: tool names and sources from the knowledge path (`Message.meta.sources` is written when retrieval runs). Guardrail hits live in the engine result more than in a dedicated column. Where the code stores a guard result on `meta`, show the keys. Do not parse the body to invent a guardrail. If a turn has no meta, the viewer says “No decision payload”, which is an honest gap, not a blank you fill with a guess.

Cost for the conversation: `CostEvent` rows where `conversationId` matches. Model, tokens, usd, kind.

Failed outbound: status `failed`, `not_sent`, or `window_closed`. The row has a Retry button when `support.write` and the window is open and the body is still on the message. Retry calls a **NEW** `POST /v1/admin/support/messages/:id/retry`, which calls `DeskService.deliver` again for that message inside `withWorkspace` for the conversation’s workspace. It does not invent a new body. Audit `message.retry` with the message id and the workspace id. `safeAuditMeta` will drop a key named `body`. Do not put the text in `meta`.

`kill.sends` still wins. Retry during a kill switch returns 409 `sends_paused`.

## What stays on the brokerage app

Approve, handoff, assign, and free-text reply stay `POST /v1/conversations/:id/approve` and its neighbours. View-as is read-only, so you watch a thread here and, if you must reply, you do it as a member of that workspace from a normal login. This track does not add a “reply as the brokerage” box.

## Checklist

- [ ] A phone search does not return another workspace’s lead for a mismatched number.
- [ ] Support JSON has no full phone. Owner JSON does, and writes `PiiAccessLog` on the detail open.
- [ ] Finance receives 403.
- [ ] Retry on a `window_closed` message is refused with the window state in the error.
- [ ] Retry does not call Meta while `kill.sends` is on.
- [ ] Message bodies are absent from `AuditEvent`.
