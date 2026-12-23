# PrimeTask Founder HQ — implemented scope and boundaries

## Architecture

Founder HQ is a separate static frontend in `/founder-frontend/`, suitable for a separate Vercel project and hostname, backed by routes mounted at `/api/founder`. It reuses the canonical `User` records and existing service collections; it creates neither Founder/member accounts nor wallets. The existing operational frontend and its routes were not changed. The existing `User.role` enum already includes `founder`.

Founder sessions use the `ptw_founder_session` HTTP-only cookie and a JWT issuer/audience pair dedicated to Founder HQ. Each login is registered in the independent `FounderSession` collection and protected requests check the record for revocation/expiry and update its last-seen timestamp. Requests also load the canonical user and require `role === "founder"`, active status, matching session version, and existing device authorization. Mutations require a same-site CSRF cookie/header pair. Founder permissions do not inherit the `admin` role.

## Endpoints currently implemented

- `POST /api/founder/auth/login`; `GET /api/founder/auth/session`; `POST /api/founder/auth/logout`
- `GET /api/founder/dashboard`
- `GET /api/founder/device-transfers`; `POST /api/founder/device-transfers/:requestId/approve`; `POST /api/founder/device-transfers/:requestId/reject` (direct Founder review; each outcome is transactionally audited with Founder identity, timestamp, account, and device details; no review reason is required)
- `GET /api/founder/security/sessions`
- `GET /api/founder/users`; `GET /api/founder/users/:id`; `PATCH /api/founder/users/:id/status` (member suspend/reactivate; reason required; member sessions invalidated)
- `GET /api/founder/minutes`; `GET /api/founder/minutes/:userId/history`; `POST /api/founder/minutes/:userId/adjust`
- `GET /api/founder/uplines`; `POST /api/founder/uplines/:memberId`
- `GET /api/founder/wallets`; `GET /api/founder/wallets/:userId/transactions` (no wallet mutation routes)
- `GET /api/founder/jobs`
- `GET /api/founder/activities`; `GET /api/founder/audit`
- `GET /api/founder/announcements`; `POST /api/founder/announcements`

## Canonical models reused

`User`, `Membership`, `TranscriptionMinuteWallet`, `TranscriptionMinuteTransaction`, `Wallet`, `WalletTransaction`, `TranscriptionWallet`, `TranscriptionWalletTransaction`, `NotesWallet`, `NotesTransaction`, `DataEntryWallet`, `DataEntryTransaction`, `MarketingWallet`, `MarketingWalletTransaction`, `TranscriptionJob`, `TranscriptionSubmission`, `AcademicJob`, `AcademicApplication`, `NotesTask`, `NotesSubmission`, `DataEntryOrder`, `DataEntrySubmission`, `SecurityEvent`, and `PlatformAnnouncement`.

Three Founder-only collections are introduced: `FounderAuditLog` for append-only Founder action history, `FounderReferralHistory` to retain each upline change, and `FounderSession` for separate login/session history and revocation. Minute adjustments and member status changes require and record a reason; upline changes run in MongoDB transactions and record the Founder identity, before/after state, and time without requiring a reason. Suspending/reactivating a member increments their `sessionVersion` to invalidate existing sessions. Status actions are restricted to `role: "user"`; Founder and administrator accounts cannot be changed through this endpoint. Do not deploy these mutation routes on a MongoDB topology that does not support transactions; those operations fail closed without applying changes.

Founder account status and membership are separate. Suspend/reactivate actions control sign-in and invalidate sessions only; they never grant, renew, cancel, or otherwise modify a membership record. Reactivating an account without a membership is allowed, and a suspended account's existing membership is left untouched. The directory displays the account status separately from the latest membership record.

## Current UI and known limitations

Delivered UI views are overview, direct Founder device-transfer review with automatic audit logging, member directory/profile inspection with reasoned suspend/reactivate actions, Founder profile and picture management, transcription minute balances/adjustment, referral links/upline changes, a read-only wallet summary/history, cross-service job monitoring, activity/audit, and announcement archive/create. Dashboard metrics are derived from existing database records. Wallet monitoring does not expose mutation endpoints.

The shared announcement model is used; future start dates activate using its existing `startsAt` field, but delivery/read receipts are not implemented. Existing activity sources do not provide one normalized event stream for every historical member/job action, so the activity feed combines the existing security event chain with Founder HQ audit events rather than claiming complete live activity. Job status fields are displayed as recorded by their service-specific models; Academic Writing currently uses applications and awarded job state, not a universal work-submission model. Private media signing/inspection, minute adjustment review UI, referral-history UI, analytics date-range/report export, PDF/CSV, uptime/backup monitor, personal notes, milestones, and admin-performance observation remain outstanding. No wallet data can be modified through Founder HQ.

## Database changes

No existing data migrations, index changes, or edits to canonical financial records are introduced. Mongoose creates/uses the three Founder collection schemas and their declared indexes under the deployment's existing model-index policy.

## Deployment

Deploy `founder-frontend/` as a separate static project and configure its API rewrite to the existing backend. Add the actual Founder site origin to backend `FRONTEND_ORIGINS`; the hard-coded custom-domain allowlist includes `https://founder.primetaskworkspace.com`. Verify the production reverse proxy forwards `X-Forwarded-Host` correctly for cookie/domain behavior, and ensure the deployed MongoDB supports transactions before enabling the mutation operations.