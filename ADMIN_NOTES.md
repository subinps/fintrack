# Admin panel — legal and privacy notes

What the admin panel now collects, stores and shows, written so the privacy policy and terms can be updated to match. **The legal pages themselves have not been edited.** Each heading below is a change the documents need; the "Where it lives" line points at the code that makes the claim true.

## 1. Operators can access account metadata

The policy should say that an administrator of the instance can see, for any account: email address, display name, role, account status (active or suspended), whether the email is verified, whether a password is set, whether MFA is enabled, signup and last-active timestamps, timezone, locale, and the number of records the account holds (accounts, transactions, attachments, sessions, API tokens, AI tool calls) plus total attachment bytes.

It should also say what an administrator **cannot** see: transaction descriptions, amounts, categories, account balances, budgets, splits, attachment contents, and the content of AI conversations. The user detail endpoint selects metadata only (`backend/src/routes/admin.ts`, `GET /api/admin/users/:id`) and `backend/tests/admin-panel.test.ts` asserts that no password hash, token, or transaction field is returned.

Suggested wording: *"Instance administrators can view account metadata (such as your email address, sign-up date, last activity, and how many records you hold) to operate the service. They cannot view your financial records, transaction details, or AI conversation content."*

## 2. Session metadata is visible to operators

Device label, IP address, and last-active time for the five most recent sessions appear on a user's admin detail page. The policy already covers session metadata for security purposes; add that administrators can see it, and that an administrator can revoke sessions (which signs the user out everywhere).

## 3. Administrative actions are logged

Every privileged action is written to an audit trail retained for 365 days by default: who acted (id **and** email address, denormalised so the record survives account deletion), what they did, which account it affected (id and email), a sanitised metadata object, IP address and user agent of the admin, and a timestamp. Note the retention period in the policy, and note the two consequences for data-subject requests: an admin's email address survives in the audit trail after their own account is deleted, and a deletion is itself recorded.

Suggested wording: *"Administrative actions on your account (such as a suspension, role change, session revocation, or deletion) are recorded in an audit log with the administrator's identity and the time, and are retained for up to 12 months for security and accountability."*

## 4. Request metrics are aggregated and hold no personal data

Per-minute rollups store: the minute, the Express route pattern (`/api/transactions/:id`, never the actual URL), the HTTP status class, a request count, an error count, a total and maximum duration, and a latency histogram. No IP address, user id, query string, path parameter or request body is stored. This can be described to users and, realistically, does not count as personal data — the policy should still disclose that the service keeps aggregated operational metrics, and that they are pruned after 30 days by default.

## 5. Signup and maintenance controls affect availability

The service may close registration or enter maintenance mode at an operator's discretion, and in maintenance mode every API call except authentication, app-version lookup, health checks and the admin API returns `503`. Terms should keep the existing availability language but note that registration can be closed without notice — that is now a runtime toggle, not a deploy.

## 6. App version floors can prompt an update

`GET /api/app/versions` is public and unauthenticated and returns the minimum and latest app versions plus release notes. The mobile app uses it to prompt for an update. Disclose that the client sends its platform and version (it already does so in other requests) and that an outdated client may be asked, or required, to update before continuing.

## 7. Suspension and deletion

An operator may suspend an account (which blocks sign-in with `403 ACCOUNT_SUSPENDED`) with a reason recorded in the audit log, or delete it. Deletion goes through the same cascade as the user-initiated delete in Settings (`backend/src/lib/delete-user-account.ts`), so "delete my account" and "account deleted by an operator" have identical data consequences — the policy can say so plainly.

## 8. Who is an administrator

The instance is self-hosted: whoever deploys it controls who holds the admin role, and on first boot the oldest account is promoted. The policy should not promise an independent support team when, on a self-hosted instance, the operator and the administrator are often the same person.

## Open items for the user

- Decide the audit-trail retention figure for the policy. The default is 365 days; `retention.auditDays` accepts 30 to 3650, so a self-hoster can change it and the policy text should say "up to" rather than a fixed number.
- Decide whether the policy names the operator or refers to "the operator of this instance". Self-hosted deployments cannot name a company.
- Data-export requests: an admin's email address can remain in the audit trail after their account is deleted. That is deliberate (accountability) and should be stated rather than silently exempted.
