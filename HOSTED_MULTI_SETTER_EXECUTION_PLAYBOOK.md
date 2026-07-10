# VoiceCake Hosted Multi-Setter Execution Playbook

Date: 2026-07-09

Status: execution playbook. G0 business decisions remain pending. This is the operating document for future implementation conversations. It complements [HOSTED_MULTI_SETTER_PLAN.md](HOSTED_MULTI_SETTER_PLAN.md), which remains the architecture and infrastructure baseline.

## 1. Outcome

Turn VoiceCake Call Console into a protected, multi-setter product without giving setters source code, a local app copy, live database files, recordings, or secrets.

First usable release:

```text
Setter browser
  -> ngrok assigned free HTTPS development domain
  -> VoiceCake native username/password session
  -> centralized current Python app
  -> local SQLite/filesystem data on trusted host
```

Later release:

```text
Cloudflare Pages
  -> Cloudflare Access
  -> Worker API
  -> D1 relational data
  -> R2 recordings
  -> queue-based transcription
```

Do not merge these releases into one rewrite. First release proves secure roles, campaign assignment, and remote workflow while preserving existing calling, recording, transcription, and Sheets behavior. Second release removes dependency on always-on host only after first release is stable.

## 2. Non-Negotiable Rules

- GitHub holds code and safe project documentation only.
- `VoiceCake Call Console/VoiceCake_Data/`, recordings, transcripts, exports, backups, secrets, Chrome data, and generated artifacts remain local and uncommitted.
- No setter receives repository access, a zip handoff, application folder, SQLite file, local data folder, service-account JSON, or provider secret.
- Backend authorization is mandatory. Hidden UI controls are never authorization.
- Every destructive operation is auditable and every database migration has a restorable backup.
- B4 creates no Cloudflare resources. Do not expose a raw local port; ngrok is the only approved public bridge.
- Existing live data is never used for a public-access test. Use fake, disposable test data and test accounts first.

## 3. Current-State Contract

These are implementation facts, not assumptions:

- Backend: `VoiceCake Call Console/voicecake-call-console/app.py` on Python `ThreadingHTTPServer`.
- Frontend: `VoiceCake Call Console/voicecake-call-console/static/`.
- Runtime database: SQLite under local `VoiceCake_Data/`.
- Lead source: local Excel workbook.
- Current campaign tables: `campaigns` and `campaign_leads`.
- Browser recorder uploads to `/api/recordings`; backend converts uploaded audio to MP3 and saves it locally.
- Transcription job state is in SQLite; transcripts also have local text/JSON artifacts.
- Existing Google Sheets KPI and transcript sync remain important integration points.
- B1-B3 now provide role/ownership enforcement. B4 adds native remote sessions and isolated ngrok publication only.

Before an implementation batch, confirm current source with CCE and then open only source files CCE identifies. Do not treat this document, Graphify output, or a previous conversation as a substitute for current source inspection.

## 4. Product Roles And Access Contract

### Owner

Full control: users, roles, secrets, provider configuration, imports, exports, all campaigns, all recordings/transcripts, bulk deletes, retention policy, and billing choices.

### Manager

Operational control: campaigns, assignment, all leads/logs/KPIs, QA review, recordings/transcripts, and approved imports/exports. Manager cannot change provider secrets, storage provider, or owner accounts unless explicitly granted later.

### Setter

Assigned-work control only: assigned active campaign, permitted lead queue/detail, own call log and follow-up, own recording upload, own recordings/transcripts, and own KPIs. Setter cannot view other users' data or any system settings.

### Enforcement Table

| Capability | Owner | Manager | Setter |
| --- | --- | --- | --- |
| Manage users and secrets | Yes | No | No |
| Create/import/delete campaigns/leads | Yes | Yes | No |
| Assign campaign | Yes | Yes | No |
| Read all logs/recordings/transcripts | Yes | Yes | No |
| Read assigned work | Yes | Yes | Yes |
| Create call log/follow-up | Yes | Yes | Assigned only |
| Upload recording | Yes | Yes | Own call only |
| Run Sheets sync/export | Yes | Yes | No |
| Change retention/provider settings | Yes | No | No |
| Bulk delete | Yes | No | No |

Permission checks occur in backend route handlers before data access and again in file/audio download routes. Frontend visibility follows those checks, never replaces them.

## 5. Agent Authority And Human Gates

Goal: Codex executes work; human input is limited to identity, business decisions, and explicit external side effects.

### Codex Executes

- Inspect code, write code, run tests, create local backups, update safe documentation, commit, and push.
- Create database schema migrations and verify migration/rollback on a disposable copy.
- Build role-aware UI and backend permission tests.
- Operate signed-in ngrok pages through Chrome after access is available.
- Inspect assigned ngrok development domain after sign-in and start one public endpoint only after action-time approval.
- Validate remote route, denied access, disabled user, assigned campaign flow, recordings, transcripts, and Sheets sync with fake data.

### Human Supplies Or Confirms

| Gate | Human action | Why it remains a gate |
| --- | --- | --- |
| G0: business choices | Confirm initial username roles, test campaign mapping, retention thresholds, and whether manager exports are allowed | Product policy, not code inference |
| G1: account sign-in | Sign into ngrok/Google and enter one-time codes when asked | Account authentication cannot be inferred or bypassed |
| G2: public route | Approve exact assigned ngrok HTTPS URL and loopback origin publication | Changes public reachability |
| G3: billing | Approve any paid plan, payment method, or spend limit | External financial commitment |
| G4: production data | Approve move from fake data to real setter/real campaign | Real business-data exposure |
| G5: destructive action | Approve bulk delete, permanent data purge, or irreversible provider migration | Prevents accidental data loss |
| G6: CAPTCHA | Confirm whether Codex should solve a presented CAPTCHA | Browser safety requirement |

At a gate, Codex asks one exact question: action, target account/site, data affected, and expected outcome. Human responds once; Codex performs remaining clicks and verification.

### Chrome And Computer Use

- Use Chrome control for ngrok and other web accounts because it uses existing logged-in browser state.
- At start of a browser batch, verify Chrome extension connection; availability can change between conversations.
- Prefer provider API/CLI when it is already authenticated and materially safer or more deterministic.
- Use Computer Use only when a necessary native desktop surface cannot be completed through Chrome or CLI.
- Never copy secrets into source, chat, browser-visible logs, or GitHub. Keep service-account material local or in provider secret storage.

## 6. Model And Reasoning Policy

### Default Choice

Use GPT-5.6 Terra with `Very High` reasoning for a normal cross-file implementation batch. Use `High` for small, contained fixes or failing-test follow-ups. Use `Ultra` only for security design/review, public endpoint publication, or architecture decisions crossing backend, frontend, data, and deployment.

Use GPT-5.5 Extra High only as optional independent review before first real-data rollout. It is a second opinion, not the daily implementation model.

Public OpenAI guidance names Sol as strongest and Terra as balanced, with performance competitive to GPT-5.5 at lower cost. It does not publish a benchmark matrix for every Codex picker combination such as Terra High versus Terra Very High versus Terra Ultra. Treat exact model picker availability as workspace-specific.

### Escalation Rules

| Work type | Model/reasoning | Reason |
| --- | --- | --- |
| CCE retrieval, code orientation, one-file test fix | Terra High | Enough reasoning; avoid overspending |
| Role model, schema migration, permission checks, role-aware UI | Terra Very High | Shared contracts across frontend/backend/data |
| Native session policy, public exposure, migration design, final security review | Terra Ultra | Cross-cutting risk justifies extra deliberation |
| Independent go-live audit | GPT-5.5 Extra High or Terra Ultra | Diversity or highest available review |

Do not use Ultra merely because it exists. Ultra is a deliberate escalation, not an always-on setting.

## 7. Tool Routing And Token Discipline

Use every available tool where it creates signal. Do not use tools ceremonially.

| Tool | Mandatory trigger | Expected use | Token/cost control |
| --- | --- | --- | --- |
| CCE | Every non-trivial implementation batch | `session_recall`, targeted `context_search`, exact `expand_chunk`, then record decision/code area | Query first; source only relevant functions; retain standard compression |
| Graphify | Architecture, dependencies, caller/data-flow questions when `graphify-out/graph.json` exists | `graphify query`; use `path` or `explain` when tracing one relationship | Use small query budgets; do not rebuild graph for routine edits |
| Ponytail | Every code/design decision | Reuse current patterns, standard library, native platform behavior, smallest safe diff | No speculative framework, one-off abstraction, or dependency |
| Chrome control | Existing logged-in web account, ngrok, OAuth, browser verification | Inspect visible state, configure, verify exact success signal | One focused task/session; avoid repeated broad DOM dumps |
| Computer Use | Native UI required and Chrome/CLI cannot perform task | Minimal, visible operation | Use only as fallback |
| Agent Reach + official docs | Current provider limits, changing ngrok/OpenAI facts, unfamiliar external service | Fetch official source before designing against a limit | Search narrowly; cite primary docs; do not research repeatedly |
| Git | Every safe batch completion | status, pull before edit, verify stage, commit, push | One intentional commit per complete batch |
| Browser/local tests | Any user-facing or permission-sensitive change | Test exact changed flow and forbidden flow | Focus on affected page/endpoints, not broad manual retest |

### Standard Batch Loop

1. `git status -sb`; preserve unrelated changes.
2. `git pull --ff-only` before editing.
3. CCE `session_recall` and `context_search`.
4. Graphify query only if flow/dependency reasoning is needed.
5. Read exact current source. Trace callers before editing shared behavior.
6. Apply smallest safe diff with Ponytail full discipline.
7. Run focused checks, then affected UI/browser check.
8. Back up data before migration; verify no protected path is staged.
9. Record CCE decision/code area.
10. Commit safe code/docs with clear message; push.

### Context Budget Rules

- Do not reread whole `app.py`; retrieve narrow chunks and open only needed ranges.
- Prefer CCE output at standard compression for orientation; expand only target chunks.
- Use Graphify `--budget` around 1,200-1,800 tokens for a single architecture question.
- Do not rebuild Graphify output unless source changed and updated graph is needed for later architecture work.
- Avoid duplicate parallel research. One authoritative source is enough for a stable fact.
- Keep code batches bounded to one behavior change and one verification contract.
- Stop after a batch passes its acceptance contract; do not opportunistically refactor neighboring code.

## 8. Preflight Batch: B0

### Purpose

Create a reliable starting point before auth or migration work. No public URL and no product behavior change.

### Codex Work

1. Pull latest code and inspect worktree.
2. Confirm `.gitignore` protects live data, backups, recordings, transcripts, exports, and secrets.
3. Create a timestamped local backup of SQLite and any schema-adjacent configuration before migration work. Backup remains ignored.
4. Capture current schema, route inventory, and affected endpoint list in a safe implementation note or test fixture, never with live values.
5. Verify backend compiles with bundled Python.
6. Identify existing test pattern; add only minimal focused tests if project has a natural location.

### Human Gate

G0: provide initial username roles and confirm role policy:

- owner username
- manager username
- first test setter username
- chosen initial identity source: VoiceCake-native username/password session
- first test campaign and fake data source
- retention defaults
- whether managers may export

### Acceptance

- Restorable database backup exists locally.
- Protected files remain ignored and unstaged.
- Current backend compiles.
- Route inventory identifies every manager/admin capability and every file-serving route.

### Rollback

No schema or behavior change. Delete only disposable test fixtures; retain backup.

### Commit

Only if safe test/docs/config changes exist. Suggested message: `Prepare multi-setter security baseline`.

## 9. Identity And Authorization Batch: B1

### Purpose

Add identity, role enforcement, disabled-user rejection, and audit trail while application remains local-only.

### Required Design

Add minimal SQLite tables/columns:

- `users(id, username, email, password_hash, display_name, role, status, created_at, updated_at)`
- `audit_events(id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)`
- `campaigns.assigned_user_id` nullable initially
- `call_logs.setter_user_id` nullable for preexisting rows
- `transcription_jobs.setter_user_id` nullable for preexisting rows

Use a one-user-per-campaign column first. Do not create a join table until shared campaigns are a demonstrated requirement.

### Required Backend Changes

1. Add idempotent schema migration in `ensure_database()`.
2. Add a small `current_user()` boundary:
   - local loopback owner fallback only in local development;
   - remote request identity from a server-side native session;
   - no unverified email/header trust;
   - disabled, unknown, missing, invalid, or rate-limited credentials rejected.
3. Add `require_role()` / `require_assigned_campaign()` helpers close to request handling.
4. Gate every route before loading data or opening local file paths.
5. Redact local filesystem paths from setter-safe configuration and payloads.
6. Write audit events for user creation/disable, role change, assignment, export, settings changes, and destructive action.
7. Preserve current local owner workflow so development is not locked out.

### Explicitly Gate Before Public Exposure

- `/api/config`
- local folder/open-recording actions
- imports, deletes, exports, Sheets sync, transcription settings
- broad logs, recordings, transcripts, campaigns, and KPI routes
- any direct recording download or audio streaming route

### Required Tests

| Test | Expected result |
| --- | --- |
| local owner fallback | local development still works |
| disabled user | rejected before data access |
| setter requests admin route | 403/denied response |
| setter requests another setter's recording | 403/denied response |
| manager requests assigned-work route | allowed |
| owner changes user status | audit event written |
| config for setter | no local path or secret-shaped value |

### Human Gate

None after G0 unless an identity-policy decision is missing.

### Acceptance

- No permission decision depends on UI state.
- Existing owner path remains usable locally.
- Tests cover positive and negative permission paths.
- Migration works on a disposable copy and backup restores.

### Rollback

Restore database backup and revert only B1 commit. Never attempt ad hoc SQL rollback against live data without restored backup proof.

### Commit

Suggested message: `Add VoiceCake user roles and endpoint guards`.

## 10. Assignment And Ownership Batch: B2

### Purpose

Make campaigns and resulting activity belong to a setter without altering existing call outcome flow.

### Required Changes

1. Manager/owner can assign one active campaign to one setter.
2. Setter campaign list returns only assigned active campaign(s).
3. Lead queue only returns leads in setter's assigned campaign.
4. New call log, follow-up, recording, and transcription records inherit authenticated setter identity server-side.
5. Existing rows stay readable to manager/owner; do not fabricate historical setter ownership.
6. KPI queries add setter filter/grouping without changing current aggregate definitions.
7. Assignment or reassignment produces audit event.

### UI Changes

- Campaign page: owner/manager assignment control with active/disabled user guard.
- Setter console: no campaign selector when only one assigned campaign is valid; show clear empty state when none is assigned.
- Logs/recordings/transcripts/KPIs: role-aware data source, not merely hidden tabs.

### Required Tests

- Setter A cannot enumerate Setter B campaign or lead IDs.
- Setter A cannot post/update a log for unassigned campaign/lead.
- New recording/transcription job carries setter ID even if client omits or tampers with it.
- Manager can reassign campaign; next setter query reflects new assignment.
- Old unassigned historical data does not disappear from manager view.

### Human Gate

G0 detail: confirm first test campaign-to-setter mapping. Codex can enter mapping after it is supplied.

### Acceptance

- A fake setter completes call flow on assigned fake lead.
- Same setter receives denied response for unassigned fake lead.
- Manager sees accurate cross-setter totals.

### Rollback

Disable test user/assignment first; restore backup only if schema/data migration itself fails.

### Commit

Suggested message: `Assign VoiceCake campaigns to setters`.

## 11. Role-Aware Product Surface Batch: B3

### Purpose

Finish practical setter experience and manager oversight without leaking capability through stale pages, direct URLs, or downloads.

### Product Scope

- Setter Console: assigned queue, dial handoff, outcome, notes, callback/meeting, recorder, own history.
- Setter Logs: own data only.
- Setter Recordings/Transcripts: own authorized assets only, no filesystem paths.
- Setter KPIs: own daily/week snapshot.
- Manager: all current operational views plus assignment and QA context.
- Owner: user management and protected settings.

### Implementation Notes

- Keep existing provider-agnostic dialing behavior. The web app initiates `zoomphonecall://` or `tel:` handoff; it does not replace local calling app.
- Browser recording still requires fresh user consent for screen/system audio. Do not promise silent system-audio capture.
- Use API errors as source of truth. UI should render denied/empty states cleanly but must not imply access is granted.
- Avoid duplicating page logic. Reuse existing shared frontend helpers when present.

### UI Verification

Test desktop and narrow viewport for:

- no overflow/overlap
- assignment empty state
- denied route behavior
- recorder states
- callback save states
- recording/transcript error states
- manager/setter navigation difference

### Human Gate

None beyond review of fake-data behavior. User can request a visual polish pass after functional acceptance.

### Acceptance

- Setter browser account sees only setter surface and data.
- Manager account sees aggregate operations.
- Direct URL/API attempts cannot bypass backend role check.
- Current call, record, outcome, follow-up, and transcript workflow remains intact for authorized role.

### Rollback

Revert B3 commit. B1/B2 permissions remain in place; never roll those back merely to restore a UI behavior.

### Commit

Suggested message: `Make VoiceCake console role aware`.

## 12. Protected Remote Bridge Batch: B4

### Purpose

Make centralized current app accessible to invited users without distributing code or local data.

### Precondition

B1-B3 acceptance complete using fake data. No exception.

### Native Session And ngrok Configuration

1. Create only internal disposable username accounts: `owner`, `manager`, `setter1`, `setter2`, and `setter3`; optional labels use `.test` only.
2. Hash passwords server-side, issue Secure/HttpOnly/`SameSite=Strict` session cookies, support logout, and rate-limit failed login attempts.
3. Bind isolated fake-data service to `127.0.0.1:8766`; never forward desktop port `8765`.
4. Sign into free ngrok account and inspect its assigned development domain read-only.
5. Install/configure ngrok with credentials outside Git and use exact assigned HTTPS development URL.
6. Start only one approved `ngrok http 127.0.0.1:8766 --url https://<assigned-domain> --inspect=false` endpoint; inspection/replay must stay off because login bodies contain passwords.
7. Do not create Cloudflare zone, DNS, Access, Tunnel, R2, D1, or Workers resources.

### Human Gates

- G1: sign in to ngrok and complete one-time auth.
- G2: approve exact assigned HTTPS URL and publication from `127.0.0.1:8766` after Codex presents them.
- G3: approve any plan/payment change if free tier does not cover selected service.

### Fake-Data Remote Test Script

| Scenario | Expected result |
| --- | --- |
| unknown username opens URL | native login denies without account enumeration |
| approved fake setter signs in | setter app scope only |
| disabled in-app user signs in or reuses a session | app denies before data access |
| setter calls protected endpoint directly | backend denies |
| manager opens app | manager operations available |
| owner disables test setter | session revoked and future login denied |
| ngrok host/agent offline | clear operational failure; no alternate local-data exposure |

### Operational Requirements

- Host machine remains on, online, patched, and backed up.
- Document host restart, app restart, ngrok restart, and backup verification.
- Acknowledge ngrok free browser warning manually; do not bypass it in app code.
- Record approved URL and non-secret endpoint status in safe docs, never authtoken material.

### Acceptance

- A remote test setter performs complete fake call logging flow.
- Owner disable/reset revocation works at native-session level.
- No source, raw local path, secret, or unauthorized recording is visible remotely.

### Rollback

Stop ngrok endpoint. Keep local desktop app available to owner and preserve non-secret recovery notes.

### Commit

Only safe deployment docs/config templates. Suggested message: `Document protected VoiceCake remote rollout`.

## 13. Manager Dashboard And QA Batch: B5

### Purpose

Give manager/owner operational visibility without creating a second analytics system.

### Required Metrics

- calls by setter/day/campaign
- decision-maker reached
- pitched
- booked
- callback
- gatekeeper
- recording coverage
- transcript completion, pending, and error count
- follow-up due count
- QA queue for kept recordings/transcripts

### Implementation Rules

- Derive metrics from existing call logs/transcription jobs first; no duplicate event warehouse.
- Define each metric in code/docs once and preserve Google Sheets mapping.
- Show manager all data, setter own data only.
- Use date picker/filter controls already consistent with VoiceCake UI.
- Add no dashboard until B1-B4 data ownership is trustworthy.

### Acceptance

- Dashboard totals reconcile with existing logs for fake data.
- Manager filter by setter/campaign works.
- Setter endpoint cannot obtain other-setter metric data.

### Rollback

Revert dashboard-only commit; data model and permissions stay intact.

### Commit

Suggested message: `Add manager setter performance dashboard`.

## 14. Storage Abstraction Batch: B6

### Purpose

Prepare for R2 without a premature cloud rewrite or a second recording pipeline.

### Minimal Abstraction

Add storage metadata independent of local absolute path:

- storage provider: `local` then later `r2`
- object key or local relative key
- MIME type
- byte size
- duration
- retention status: `temporary`, `kept`, `deleted`
- deletion deadline

Do not add a generic storage framework with multiple unused adapters. One local implementation plus a narrow interface at existing recording read/write boundary is enough.

### Retention Policy

Approved future B6/B7 policy:

- Preserve transcript text and spreadsheet-sync flow for every call.
- Keep audio only when contact type is decision maker, manager, or gatekeeper **and** recording duration is greater than 120 seconds.
- For every other call, or any recording 120 seconds or shorter, mark audio for deletion only after transcription succeeds.
- Never delete audio when transcription fails.
- Audio deletion and any keep override must be permission-checked and write an audit event.

This policy is recorded only in B0/B1. Do not add destructive audio deletion until B6/B7 acceptance and fake-data verification.

### Acceptance

- Existing local recording playback continues through permission-checked route.
- No payload exposes raw absolute local path to setter.
- Retention decision is reproducible from metadata and audit event.

### Rollback

Disable retention job before reverting code. Never mass-delete during first release.

### Commit

Suggested message: `Prepare recording storage migration`.

## 15. R2 And Queue Migration Batch: B7

### Purpose

Move recording objects and transcription workflow to cloud storage only after B4 production bridge is stable and B6 metadata is proven.

### Required Design

- Use R2 bucket private by default.
- Browser uploads directly through short-lived signed path or Worker-proxied upload; do not expose bucket credentials to browser.
- Store original WebM/Opus unless a business requirement proves MP3 conversion is required.
- Audio playback uses permission-checked, time-limited URL or Worker stream.
- Record object metadata in database.
- Queue transcription after successful upload.
- Store transcript text/segments in database; manage object lifecycle from retention metadata.
- Keep local storage as rollback provider until migration verification passes.

### Human Gates

- G1: Cloudflare sign-in if session changed.
- G2: approve bucket name, access boundary, and production upload hostname.
- G3: approve any cost or service-plan change.
- G5: approve irreversible migration or deletion of verified local copies.

### Acceptance

- Setter can upload authorized fake recording without seeing bucket credentials.
- Other setter cannot play or download it.
- Transcript job moves through queued/completed/failed states visibly.
- Retention job handles one fake delete candidate and records audit event.
- Restore from local provider is demonstrated before any production cutover.

### Rollback

Switch storage provider to local, stop new cloud uploads, retain R2 objects, and investigate. Do not delete cloud objects as a rollback step.

## 16. Cloud-Native API Migration Batch: B8

### Purpose

Remove always-on local host only after role, storage, retention, and remote workflow are proven.

### Go/No-Go Conditions

Start B8 only when all are true:

- B4 remote bridge stable for agreed observation window.
- Permissions have no unresolved bypasses.
- B5 manager metrics reconcile.
- B6/B7 storage metadata and rollback path work.
- Team volume fits known Cloudflare limits or paid-plan decision is approved.
- API port scope is estimated from current route inventory.

### Porting Strategy

1. Define an API contract from current routes, not from UI guesses.
2. Port one vertical slice at a time: identity -> campaigns/leads -> logs/follow-up -> recordings -> transcripts -> KPIs/Sheets sync.
3. Map SQLite schema to D1 with explicit migration scripts and disposable test database.
4. Use R2 for audio objects; never place audio blobs in D1.
5. Replace filesystem paths with storage keys throughout affected routes.
6. Choose queue/scheduled worker mechanism for transcription and retention; avoid long work in request handler.
7. Run both routes against fake data until parity tests pass.
8. Migrate real data only with backup, reconciliation report, explicit G4/G5 approval, and rollback window.

### Non-Goal

Do not move to Workers simply because it is available. The centralized protected bridge is successful product delivery, not a temporary failure.

## 17. Permission Test Matrix

Every batch touching permissions must test these cases. Add test rows when new route families are introduced.

| Actor | Request | Expected |
| --- | --- | --- |
| unauthenticated | any protected API | denied |
| disabled user | setter-safe API | denied |
| setter A | assigned campaign/lead | allowed |
| setter A | setter B campaign/lead/log/recording/transcript/KPI | denied |
| setter A | manager endpoint/import/export/settings | denied |
| manager | all operational data | allowed |
| manager | user/secrets/provider/bulk-delete | denied |
| owner | full authorized route set | allowed |
| any authorized user | direct local path request | never receives path |

Test both direct API calls and browser UI. The direct API test is the security test; the UI test is usability validation.

## 18. Data Migration, Backup, And Rollback Rules

### Before Schema Change

1. Stop or quiesce application writes when needed.
2. Copy SQLite database to ignored timestamped backup location.
3. Verify backup exists and is readable.
4. Run migration on a disposable copy first.
5. Record migration version/commit in safe documentation or audit metadata.

### Migration Principles

- Add nullable ownership columns before enforcing non-null constraints on future records.
- Do not invent setter ownership for historical logs.
- Migrate in idempotent steps where current `ensure_database()` pattern supports it.
- Maintain backward compatibility for existing rows until a deliberate backfill policy is approved.
- No destructive schema rewrite in a batch that also changes public hosting.

### Rollback Principles

- Roll back code first when possible.
- Restore database only from verified backup when migration/data integrity requires it.
- Preserve evidence of failed migration; do not delete logs, backups, or cloud objects to make status look clean.
- Document exact restore command/procedure in batch handoff before production migration.

## 19. ngrok Runbook

This is an agent-operated runbook. Codex drives Chrome after G1; it pauses at G2/G3 or another listed gate.

### Account And Endpoint

1. Open signed-in ngrok dashboard in Chrome and inspect assigned free development domain read-only.
2. Install ngrok locally, run `ngrok update`, and keep authtoken in ngrok's user config outside repository and never in app environment, source, or docs.
3. Confirm isolated service binds only `127.0.0.1:8766` with `VOICECAKE_LOCAL_DEV=0` and a disposable data root.
4. Before endpoint creation, present exact `https://<assigned-development-domain>`, loopback origin, fake-data scope, and expected reachability for one approval.
5. After approval, start one HTTPS endpoint to loopback only. Do not create Cloudflare resources or direct public port forwarding.

### Backend Identity

1. Authenticate native username/password against scrypt hashes; never require deliverable email.
2. Persist only session-token hashes; set Secure, HttpOnly, `SameSite=Strict` cookies and provide logout.
3. Reject missing, invalid, unknown, disabled, and rate-limited users before route data access.
4. Owner-only user controls create/reset/disable internal accounts; password response is one-time only and never audited.

### Production Switch

Before G4 approval, present:

- assigned ngrok URL
- loopback-only origin confirmation
- fake disposable usernames only
- backup status
- permission-test result
- fake-data remote test result
- ngrok-stop rollback switch
- expected host uptime responsibility

## 20. Observability And Operations

### Minimum Audit Events

- user created, role changed, disabled/enabled
- native login/session denial and rate-limit events
- campaign assigned/reassigned
- export, import, Sheets sync triggered
- retention keep/delete decision
- recording/transcript access denial
- destructive action request/completion

### Minimum Operational Dashboard

- service reachable status
- last successful backup
- transcription queue pending/failed
- Sheets sync last success/failure
- recording storage use and retention candidates
- active/disabled users

Avoid a separate observability stack in first release. Existing logs, SQLite metadata, ngrok dashboard, and one manager panel are enough until volume proves otherwise.

## 21. Future-Conversation Handoff Prompt

Use one of these prompts in a new Codex conversation. Replace bracketed details only when known.

```text
Work on VoiceCake batch B[number] from HOSTED_MULTI_SETTER_EXECUTION_PLAYBOOK.md.

Read AGENTS.md and HOSTED_MULTI_SETTER_EXECUTION_PLAYBOOK.md first. Preserve live-data boundary. Pull latest GitHub code before editing. Use CCE session_recall and context_search before broad source reading; use Graphify only for architecture/dependency questions; apply Ponytail full discipline.

Scope: [exact batch scope].
Human gates already approved: [G0/G1/G2 details].
Do not touch protected local data except creating required ignored backup before migration. Do not expose secrets or local paths. Implement, test positive and negative permission paths, update graph only if appropriate, commit safe changes, and push.

Use GPT-5.6 Terra [High/Very High/Ultra] because [reason]. Stop at any unapproved external side effect and state exact gate required.
```

### Examples

**B1:**

```text
Work on VoiceCake batch B1: local user/role model, backend authorization, disabled-user rejection, audit events, and protected endpoint gates. Do not configure Cloudflare or change public hosting yet. Use Terra Ultra for design/review and Terra Very High for implementation. Verify migration against a disposable copy and test denied setter paths.
```

**B4:**

```text
Work on VoiceCake batch B4-ngrok: native username/password sessions plus one ngrok free assigned HTTPS development URL. B1-B3 are accepted. Use fake test data only. Chrome control is authorized after I sign in; inspect assigned domain, then ask once at G2 before starting public endpoint from `127.0.0.1:8766`. Do not create Cloudflare resources or expose direct local port. Verify login, denial, disabled-user session revocation, manager, owner controls, logout, and ngrok shutdown.
```

## 22. Definition Of Done

### First Hosted Release Is Done Only When

- approved fake setter reaches app through assigned ngrok HTTPS URL and native session login;
- unknown user, wrong password, and rate-limited login are denied by app;
- disabled local user is denied by app;
- setter sees only assigned campaigns/leads/data;
- manager sees required operations and QA views;
- owner can create, reset, disable, and revoke user sessions;
- no local paths, source code, secrets, or unauthorized audio is exposed;
- fake-data call -> log -> recording -> transcript -> Sheets/manager visibility flow succeeds;
- backup and rollback procedure has been demonstrated;
- each implementation batch is committed and pushed with only safe files staged.

### Cloud-Native Release Is Done Only When

- API parity is demonstrated vertical slice by vertical slice;
- D1/R2 permission and retention behavior is tested;
- no browser receives provider credentials;
- transcription queue has observable retry/failure behavior;
- real-data migration has backup, reconciliation, explicit approval, and rollback window;
- local-host dependency is removed only after live acceptance.

## 23. Sources And Verification Cadence

The architecture baseline keeps source links in [HOSTED_MULTI_SETTER_PLAN.md](HOSTED_MULTI_SETTER_PLAN.md#sources-checked). Re-verify changing provider limits, pricing, ngrok behavior, Worker/D1/R2 limits, and model availability immediately before a batch depends on them. Use official provider documentation first.

Current model-positioning references:

- OpenAI GPT-5.6 preview: https://help.openai.com/en/articles/20001325-a-preview-of-gpt-5-6-sol-terra-and-luna
- OpenAI GPT-5.6 launch: https://openai.com/index/previewing-gpt-5-6-sol/

## 24. Immediate Next Action

Current immediate action: complete B4-ngrok fake-data verification after G1 sign-in and G2 endpoint approval. Do not start Cloudflare publication, R2, D1, or a Worker port.
