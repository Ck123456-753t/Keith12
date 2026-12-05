# PrimeTask AI — Volume 06 Architecture & Production Handover

## Status and scope

This is an implementation handover, not a production-readiness certificate. Existing Workspace authentication and the existing AI implementation remain in place. Volume 06 made limited production-hardening changes and documents remaining acceptance gaps; external services, credentials, deployment storage, backup restoration, and a production database were not available for verification.

## Architecture verified

- Workspace session authentication is reused. `requireAuth` validates JWT issuer/audience/expiry, active user status, and `sessionVersion`; the portal middleware also validates database-backed operator identity and role.
- AI accounts are uniquely linked to Workspace user IDs. Conversation/message/project/file/usage routes use authenticated AI account ownership filters.
- Shared provider registry supports OpenAI-compatible, Anthropic, and Gemini adapters when server-side credentials/models are configured. A credential and configured provider were not verified in this environment; therefore no provider is certified operational here.
- Existing SSE streaming, model selection, retries/fallback configuration, request idempotency, AI usage records, and 72-hour expiration worker remain the generation path.
- AI routes are mounted at `/api/v1/ai` and existing `/api/ai`; platform admin routes remain role-gated.

## Security controls present or tightened

- Express Helmet, explicit CORS allow-list with credentials, JSON body limit, JWT session revocation/version check, protected account routes, AI request rate limit, provider timeout, ownership-scoped DB queries, file size limit, filename sanitization, signature checking, private files, secure response headers, and no browser provider keys.
- Operator conversation content is not returned in overview/list endpoints. Transcript access now requires a justification string (at least five characters), is paginated, and writes an operator audit event.
- Provider/model configuration edits now write an audit event that omits credentials and captures changed provider/model identifiers.
- AI documents are passed to generation as untrusted references; user/project/document text is not treated as platform security instruction.
- No automation execution tools are registered. AI-generated server commands are never run.

## Usage and entitlements

- Existing `AIUsage` is idempotent by `(accountId, requestId)` and records account, Workspace user, conversation, model/provider, token counts, duration, fallback, status and estimated cost.
- Added division to the usage schema and account/division/provider/model query indexes. Existing usage writers do not yet consistently populate division. This requires data writer integration and a safe backfill before division usage reporting is complete.
- `/usage?period=day|month|history` supplies aggregate totals and up to 100 recent rows.
- No wallet debits or paid entitlement activation are implemented. Configurable plan definitions, per-account/model/provider/division quotas, token caps, alerts, and entitlement enforcement are production blockers; `AI_MONTHLY_REQUEST_LIMIT` in the environment example is not an enforced limit.

## Operator controls

- Existing `/admin/config` can enable/disable configured providers and models and set model capabilities, context/token limits, pricing, default model and fallbacks. Provider credentials must remain server-side environment secrets; the API explicitly rejects credential submission.
- Existing platform-admin middleware protects operator endpoints. Configuration changes are audited without secrets.
- Operator controls do not yet manage per-division availability/capabilities/model compatibility or provider priority/health/failure dashboards. Detailed transcript views are auditable but are not a separate approval workflow.

## Data lifecycle, files and privacy

- Conversation expiration remains exactly 72 hours since activity. Saved status does not bypass expiry.
- Project files are detached from expired conversations; temporary conversation-only files are removed. Project deletion detaches conversations and deletes associated project files according to current route policy.
- AI files use local private storage by default. Do not deploy this storage mode on ephemeral/container filesystems if uploaded files must persist. Configure `AI_FILE_STORAGE_DIR` to a durable private volume or implement a production object-storage adapter before launch.
- Current processing support is limited to actual extraction of text/Markdown, CSV, XLSX, DOCX, and PPTX. PDF, DOC, XLS, and image extraction/OCR are not established. File preview returns extracted text where available.
- Project knowledge lookup is lexical keyword matching with source file references; semantic retrieval/embeddings are not implemented. Never represent it as semantic search.
- User export, account deletion workflow, orphan detection, expired session cleanup, and end-to-end data export verification remain incomplete.

## Automation and audit

- No arbitrary command execution is available. A persistent workflow scheduler, action catalogue, authorization grants, execution logs, cancellation, retries and duplicate-trigger protection are not implemented.
- Existing `AdminAuditLog` is used for operator moderation, transcript review, and now provider/model config edits. User file/conversation deletion, entitlement/usage-limit changes, account suspension, and automation lifecycle do not yet uniformly create AI audit records.
- Ordinary users have no audit-log mutation endpoint.

## APIs

- Authenticated AI routes: `/api/v1/ai/*` (legacy adapter remains `/api/ai/*`). Includes models/providers/divisions, conversations/messages, projects, files, preferences and usage.
- Operator endpoints: `/api/admin/ai/*` protected by `requireAuth` + `requirePlatformAdmin` (and admin subroutes in AI router).
- Health: `/api/health` currently indicates app process status. It is not a full DB/provider/storage readiness probe.

## Production environment

Required existing variables: `NODE_ENV=production`, `PORT`, `MONGODB_URI`, `JWT_SECRET` (minimum 32 chars), `FRONTEND_ORIGINS` / `FRONTEND_ORIGIN`. For AI providers, configure server-side `AI_OPENAI_API_KEY` + `AI_OPENAI_MODELS`, `AI_ANTHROPIC_API_KEY` + `AI_ANTHROPIC_MODELS`, or `AI_GEMINI_API_KEY` + `AI_GEMINI_MODELS`, plus `AI_DEFAULT_MODEL`. Optional controls include `AI_PROVIDER_TIMEOUT_MS`, `AI_REQUESTS_PER_MINUTE`, `AI_FALLBACK_ENABLED`, `AI_FALLBACK_MODELS`, `AI_FILE_STORAGE_DIR`, `AI_FILE_MAX_BYTES`, `AI_ACCOUNT_FILE_STORAGE_MAX_BYTES`, `AI_EXPIRATION_CLEANUP_ENABLED`, and `AI_EXPIRATION_CLEANUP_INTERVAL_MS`.

Do not expose provider keys or JWT secrets in frontend build variables. Configure MongoDB backups, durable private file storage, secret backup/rotation, TLS, CORS origins, and monitoring at the host level.

## Backup and recovery (required operational runbook)

1. Schedule encrypted MongoDB snapshots using the database provider's managed backup facility; retain daily snapshots for a documented period and periodic long-term copies according to privacy/legal requirements.
2. Back up the private AI file volume/object-store bucket with encryption and lifecycle policy. Keep file metadata and storage backups from a compatible point in time; test hash verification against `AIFile.sha256`.
3. Store configuration and secrets in a managed secret manager. Back up non-secret AI model/provider configuration through a controlled admin export; do not place credentials in source control or plain-text backup artifacts.
4. Restore MongoDB and private files into an isolated staging environment, restore secrets separately, verify application health, account ownership, sample conversations/files, expiry processing, and provider connectivity before traffic cutover.
5. Record restore date, snapshot IDs, recovery time, data loss window, verification results, and approver. Restoration has not been run by this implementation task and must be scheduled before production acceptance.

## Database index notes

Existing indexes include AI account unique Workspace identity, conversation account/activity and deletion/expiry, message conversation chronology/idempotency, file account/project/lifecycle, and unique usage request idempotency. New AI usage indexes cover account/division/time and provider/model/time. Deploy with controlled Mongoose index management; inspect index build impact and duplicate data before production rollout.

## Tests and production blockers

Prior focused AI/document tests passed (23 backend tests and 3 frontend tests in the previous implementation check). In this Volume 06 turn, the full backend `npm test` command timed out after the environment's 30-second command limit; this is not a passing full regression result. No isolated production-like MongoDB, configured live provider, persistent host filesystem, or backup restore was available.

Production acceptance remains blocked on: full regression completion; configured-provider end-to-end tests; quota/entitlement implementation; division admin controls; consistent division usage writes; file OCR/PDF/legacy format processors; semantic embeddings; durable object storage; account export/deletion; complete AI audit coverage; provider health and DB/storage readiness monitoring; and a tested recovery drill.