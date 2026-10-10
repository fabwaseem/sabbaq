# 04. Users and memberships

A user is a brokerage login. `User` holds the email, the password hash, `superadmin`, `sessionVersion`, `emailVerifiedAt`, and `googleSub`. `Membership` holds the workspace and the role (`owner`, `manager`, `agent`). `User.role` and `User.workspaceId` are the legacy pair, still written. The admin screen reads `Membership` first and shows the legacy columns only as a mismatch warning when they disagree.

An `Agent` row is the WhatsApp roster. It is not this screen. Do not merge them.

## Search

Route: `/(console)/users`. `GET /v1/admin/users`.

Query matches email, user id, and workspace slug via membership. Page size follows the shared table. Sort by `createdAt` or email.

Columns: email, verified, superadmin badge, membership count, last workspace id, created, disabled. There is no `disabledAt` on `User` today. **NEW** nullable `User.disabledAt`. A disabled user fails `DeskService.loginUser` and `resolveProductActor` the same way a bumped `sessionVersion` does. Existing sessions die on the next request because the resolver reloads the user.

Detail route: `/(console)/users/[id]`. Shows memberships, invites, and the login section below. Email is shown in full to `user.read`. This screen does not show lead phones.

## Actions

| Action | Route | Effect | Audit |
|---|---|---|---|
| Mark verified | `POST /v1/admin/users/:id/verify` | Sets `emailVerifiedAt` to now if null. | `user.verify` |
| Send password reset | `POST /v1/admin/users/:id/reset` | Calls the existing reset-token path in `AuthService` (kind `reset`, 1 hour). You do not type a password. The raw link is returned only when Resend is not configured, same as `deliverAuthMail`. | `user.reset` |
| Revoke sessions | `POST /v1/admin/users/:id/revoke` | Bumps `sessionVersion`, same as `POST /v1/auth/revoke`. | `user.revoke` |
| Disable | `POST /v1/admin/users/:id/disable` | Sets `disabledAt` and bumps `sessionVersion`. | `user.disable` |
| Enable | `POST /v1/admin/users/:id/enable` | Clears `disabledAt`. Does not restore old cookies. | `user.enable` |
| Change role | `POST /v1/admin/memberships/:id/role` | Body `{ role }` where role is `owner`, `manager`, or `agent`. Updates that membership. Also updates `User.role` when that membership’s workspace is `User.workspaceId`. Refuses to remove the last owner of a workspace, which `AuthService` already enforces on delete. | `user.role` |

`user.write` is required. You cannot disable a `User.superadmin` row from this screen. That account is the break-glass login. The button is absent and the route returns 403 `superadmin_user`.

You cannot set `superadmin` true from this UI. That flag stays a database operation you do on purpose, outside this track.

## Login history and rate limits

There is no login-history table. Failed attempts increment `RateLimitCounter` keys `login:ip:` and `login:email:` through `LoginRateLimiter` (8 per email, 30 per IP, 15 minutes). Successes are not stored.

**NEW** `LoginEvent`: `id`, `email`, `userId` nullable, `ip`, `success`, `createdAt`. Written at the end of `DeskService.loginUser` and the admin session login. Index `(email, createdAt)` and `(createdAt)`. No password, no user agent longer than 200 characters.

The user detail lists the last 50 events. `GET /v1/admin/users/:id/logins`.

Rate-limit hits: `GET /v1/admin/users/:id/limits` returns the current window counts for that email’s login key and, if you pass `ip`, that IP. It does not list every IP in `RateLimitCounter`. A separate system page shows the hottest keys.

## Invites

`AuthToken` kinds you care about: `invite` (7 days), `reset` (1 hour), `verify`, `magic`, `impersonate`. The list shows invite, reset, and verify. It does not show `impersonate` codes, and it never shows `tokenHash`.

Route: `/(console)/users/invites`. `GET /v1/admin/invites?workspaceId=&email=&kind=`.

Columns: email, workspace id, role, kind, created, expires, used. An expired unused invite can be revoked: set `usedAt` to now so it cannot be accepted. Audit `invite.revoke`. Do not delete the row.

Creating an owner invite stays on the workspace page (`POST /v1/admin/invites`), which already writes `invite.owner`.

## Checklist

- [ ] Search by email finds a user with two memberships and lists both workspaces.
- [ ] Role change to remove the last owner returns 403.
- [ ] Disable bumps `sessionVersion` and the next desk request is 401.
- [ ] Reset does not put the raw link in `AuditEvent.meta`.
- [ ] A finance session receives 403 on `GET /v1/admin/users`.
