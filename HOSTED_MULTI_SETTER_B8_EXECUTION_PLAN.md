# VoiceCake B8 Cloud-Native Execution Plan

Date: 2026-07-10
Status: B8.4/B8.5 complete in disposable staging. B8.6 migration and canary is next.

B8.0 evidence: [HOSTED_MULTI_SETTER_B8_BASELINE.md](HOSTED_MULTI_SETTER_B8_BASELINE.md).

This is the authoritative B8 operating plan. It supersedes ngrok-first
immediate-action text in the older hosted plan and playbook. B0-B7 notes remain
authoritative for behavior already shipped.

## 1. Decision

Move VoiceCake from local Python/SQLite/ngrok to one Cloudflare Worker with
Static Assets, D1, the existing private R2 bucket, Cloudflare Queues, scheduled
work, Workers AI, and existing Groq and Google credentials stored as Worker
secrets.

Use one Cloudflare-provided `workers.dev` URL. Do not require a purchased
domain, Cloudflare Access, Supabase, a second Cloudflare account, or ngrok.

B8 is a backend runtime and persistence port, not a product redesign:

- reuse current static frontend and role-aware surfaces;
- preserve current API behavior where sound;
- preserve owner, manager, and setter behavior;
- preserve server-enforced ownership and retention;
- replace Python threads, SQLite, and filesystem paths with Worker handlers,
  D1, Queue, scheduled events, and R2;
- remove host-PC dependency only after verified cloud canary.

## 2. Required Outcomes

1. One URL serves every role.
2. Setters receive credentials and browser access, never repository, local
   database, service credentials, or app folder.
3. Worker enforces role and ownership before every protected read or mutation.
4. App remains available when owner and manager PCs are off.
5. Recordings remain private and require authorization for playback.
6. Transcript persists before any automatic audio deletion.
7. Approved recordings follow retention; unimportant audio is removed after
   successful transcript persistence.
8. D1 is operational source of truth; Sheets is reporting output.
9. GitHub remains source of truth for code and safe docs.
10. Application gates enforce free-tier limits. Billing alert is not a cap.

## 3. Accepted Baseline

B0-B7 and final release smoke established:

- native username/password sessions;
- owner, manager, and setter route gates;
- disabled-user rejection and session revocation;
- campaign-to-setter assignments and server-owned setter identity;
- scoped setter logs, KPIs, recordings, leads, and follow-ups;
- manager dashboards, QA, assignment, and exports;
- owner account, settings, Keep, and cleanup controls;
- relative recording object keys and private optional R2 storage;
- transcript-before-delete retention;
- real fake-data R2 upload, transcription, playback, denial, and cleanup.

Accepted commits include `f00fc01`, `af2178e`, `61fd1e3`, `ca1e6fe`,
`3a6b949`, `8115a78`, `f90c628`, `d7cd870`, `33e85c7`, and `c72617a`.

B7 remains rollback reference only. It is not final hosting because local
Python and ngrok must stay online.

## 4. Architecture

```text
Browser
  -> voicecake-console.<account>.workers.dev
     -> Static Assets: existing HTML, CSS, JavaScript
     -> Worker fetch handler
        -> D1: identity, operations, audit, jobs, aggregates
        -> private R2 binding: recording upload/playback
        -> Queue producer: compact job IDs
     -> Worker queue handler
        -> R2 read -> Workers AI/Groq -> D1 -> retention
     -> Worker scheduled handler
        -> deferred requeue, cleanup, Sheets sync, quota reconciliation
```

One Worker avoids Pages plus separate API and queue Workers. Static assets must
bypass Worker execution where possible; only API and authenticated operations
invoke code.

`workers.dev` requires no domain. Cloudflare describes it as personal/hobby
hosting and recommends custom domains for business-critical production. The
zero-dollar plan accepts that no-SLA tradeoff. Future custom-domain routing does
not require application redesign.

## 5. Identity And Roles

VoiceCake native identity remains authoritative. Cloudflare Access is not the
product user database. Template usernames such as `setter1` are valid and need
not be real email addresses.

### Credentials

- Generate high-entropy temporary passwords; reject low-entropy choices.
- Store only salted, peppered verifier; pepper stays in Worker secret.
- Benchmark Web Crypto PBKDF2 on deployed Free Worker.
- If adequate PBKDF2 cannot fit CPU budget, use server-generated
  128-bit-or-stronger credentials with keyed HMAC verification. Do not weaken
  user-chosen password hashing.
- Existing local scrypt hashes are not silently converted. Reset cloud
  credentials explicitly during migration.

### Sessions

- Generate 256-bit random token and store only SHA-256 hash in D1.
- Use `Secure`, `HttpOnly`, `SameSite=Lax` cookie.
- Enforce expiry, logout, disable, reset revocation, and owner revocation.
- Rate-limit failed login without logging passwords or sensitive bodies.

### Capability Matrix

| Capability | Owner | Manager | Setter |
|---|---:|---:|---:|
| Same hosted URL | Yes | Yes | Yes |
| All campaigns and setters | Yes | Yes | No |
| Build and assign campaigns | Yes | Yes | No |
| Dashboard, QA, exports | Yes | Yes | No |
| Create/reset/disable users | Yes | No | No |
| Protected settings and cleanup | Yes | No | No |
| Assigned calling queue | Optional | Optional | Yes |
| Own logs, KPIs, recordings | Yes | Yes | Yes |
| Another setter's private data | Yes | Yes | No |

`GET /api/session` returns identity and capabilities. Frontend renders the
correct surface; Worker authorization remains security boundary.

## 6. Data Placement

### D1

Store users, sessions, campaigns, assignments, leads, call logs, follow-ups,
recording metadata, transcription jobs/status, recent transcript text, KPI
aggregates, QA, audit events, Sheets cursors, and quota ledger.

Never store audio blobs, provider secrets, local paths, or raw service-account
files in D1.

### R2

Use existing private Standard bucket `voicecake-recordings-private`; public
access stays disabled.

First implementation streams authenticated upload/playback through native R2
binding. This avoids browser credentials, presigning SDK weight, and CORS. If
deployed load testing shows CPU or reliability problems, change only media
transfer to short-lived object-specific presigned URLs with exact-origin CORS.

Server generates opaque object keys containing no username, customer, phone,
or local path.

### Sheets

D1 stays authoritative. Sheets receives incremental reporting rows and daily
aggregates. Never rewrite complete history after every call.

## 7. Event Flows

### Setter Call Completion

1. Browser records call and uploads once through authenticated R2 route.
2. Worker writes metadata and returns recording ID.
3. Browser posts one call result.
4. Worker derives setter from session, validates assignment, writes log, lead,
   audit, and aggregates in one D1 batch, then queues job ID.
5. Response returns updated lead, queue progress, log, and KPI delta.
6. Frontend updates without three 15-second polling requests.

### Transcription And Retention

1. Queue consumer reads private object.
2. Workers AI transcribes while allowance remains.
3. Groq Free handles allowed overflow.
4. Quota failure records `deferred`, not permanent failure.
5. Scheduled handler requeues after provider reset.
6. Transcript persists and becomes eligible for Sheets sync.
7. Retention evaluates outcome, contact type, duration, and Keep override.
8. Ineligible audio deletes only after transcript persistence.

### Manager Dashboard

- Use indexed D1 queries and daily aggregates.
- Refresh on open, visibility return, manual action, and at most once per minute
  while visible.
- Setter consoles update from mutations and do not poll continuously.

### Sheets Sync

- Scheduled incremental batch, initially every 15 minutes.
- Select only unsynced/changed rows.
- Update cursor only after confirmed batched write.
- Retry with bounded backoff; manual manager run uses same idempotent path.

## 8. Capacity Model

### Assumptions

- 3 active setters
- 200 calls/setter/day
- 600 call results and recording jobs/day
- current sample: 149 files, 186,615,201 bytes
- average recording: about 1.19 MB
- 10% queue retry reserve
- conservative 20 charged D1 row writes/call, including indexes
- event-driven setter UI and one visible manager dashboard

B8.0 must replace assumptions with measured calls, audio seconds, retained
percentage, transcript size, and D1 query metadata before production.

### Official Free Limits Checked 2026-07-10

| Resource | Free allowance |
|---|---:|
| Worker dynamic requests | 100,000/day |
| Worker CPU/memory | 10 ms/invocation, 128 MB |
| Static asset requests | Free and unlimited |
| D1 reads/writes | 5M/day, 100K/day |
| D1 size | 500 MB/database, 5 GB/account |
| Queue | 10,000 operations/day, 24-hour retention |
| R2 Standard | 10 GB-month, 1M Class A, 10M Class B/month |
| R2 egress | Free |
| Workers AI | 10,000 neurons/day |
| Groq Whisper Free | 28,800 audio seconds/day, 7,200/hour |
| Sheets writes | 300/min/project, 60/min/user/project |
| Workers Builds | 3,000 minutes/month |
| Workers Logs Free | 200,000 events/day, 3-day retention |

### Three-Setter Estimate

| Meter | Estimate | Allowance used |
|---|---:|---:|
| Worker dynamic requests | about 2,300/day | about 2.3% |
| D1 charged writes | about 12,000/day | about 12% |
| Queue operations | about 1,860/day | about 18.6% |
| R2 uploads | about 18,000/month | about 1.8% Class A |
| Sheets | incremental batches | low |

Expected bottlenecks are transcription minutes and retained R2 storage, not
accounts, Worker requests, D1 writes, Queue operations, or Sheets.

### Transcription

Workers AI Whisper Large v3 Turbo:

`10,000 / 46.63 = about 214.5 audio minutes/day`

Groq Free:

`28,800 seconds/day = 480 audio minutes/day`

Combined planning maximum:

`214.5 + 480 = about 694.5 audio minutes/day`

At 600 recordings/day:

`694.5 * 60 / 600 = about 69.4 average recorded seconds/call`

| Average audio/call | Daily audio | Result |
|---|---:|---|
| 15 seconds | 150 minutes | Workers AI alone fits |
| 30 seconds | 300 minutes | Combined providers fit |
| 60 seconds | 600 minutes | Fits with limited reserve |
| 90 seconds | 900 minutes | Does not fit free capacity |
| 120 seconds | 1,200 minutes | Does not fit free capacity |

Initial production gate: maximum 3 active setters and rolling seven-day mean
below 60 recorded seconds/completed call. Crossing either gate blocks added
setters and warns owner; it never silently buys capacity.

### R2 Retention

At 600 calls/day, 1.19 MB average, and 90 days:

| Retained | Estimated storage |
|---:|---:|
| 5% | 3.15 GB |
| 10% | 6.30 GB |
| 15% | 9.45 GB |
| 20% | 12.60 GB |

Initial policy:

- retain approved contact outcomes over two minutes plus audited Keep;
- delete ineligible audio only after transcript persistence;
- retain cloud audio 90 days;
- warn at 7 GB tracked usage and stop retained growth at 8 GB;
- archive exceptional older recordings locally before expiry when required.

No free architecture provides infinite recording storage. A second account is
not planned because it fragments data, credentials, audits, and billing risk.

### D1 And User Capacity

Warn at 350 MB and block unbounded import at 400 MB. Compact large transcript
detail after successful Sheets sync and configured transcript window while
preserving status, summary, audit, and reporting metadata.

There is no three-user/authentication cap. Hundreds or thousands of inactive
account rows are feasible. Active setters are limited by work volume:

- Queue with reserve: roughly 12 setters at 200 calls/day.
- Conservative D1 writes: roughly 25 setters.
- Transcription: about 6 setters at 30 seconds average, 3 at 60 seconds, or 2
  at 90 seconds.
- R2 90-day retention at 10%: about 2.1 GB/setter.

## 9. Zero-Dollar Gates

- `MAX_ACTIVE_SETTERS=3` at cutover; raising requires capacity review.
- Pause Workers AI before 9,500 neurons/day.
- Pause Groq before observed hourly/daily headers exhaust.
- Defer jobs instead of rapid retries.
- Warn R2 at 7 GB; stop retained growth at 8 GB.
- Warn D1 at 350 MB; block bulk import at 400 MB.
- Alert Queue at 7,500 ops/day; stop new retries at 9,000.
- Alert Worker requests at 75,000/day.
- Reconcile quota/storage ledger daily.

Call logs still save when transcription fails. Pending/failed transcripts keep
audio protected. Sheets failure leaves D1 data intact. No guard may enable paid
plan or create another account.

R2 billing is active and can charge above allowance. Existing `$0.01` alert is
notification only. Internal gates reduce, but cannot mathematically eliminate,
billing risk from account activity outside VoiceCake.

## 10. Cache, Logs, Deployment, Operations

- Edge serves versioned static assets.
- Authenticated API responses use `Cache-Control: no-store`.
- Do not add KV cache; use D1 aggregates and browser mutation state.
- Workers Logs store safe request IDs, route, status, duration, actor ID, and
  error code, never bodies, passwords, cookies, transcripts, phones, or keys.
- D1 audit events provide durable product accountability.
- Connect GitHub to Workers Builds after staging code exists.
- Production branch is `main` only after canary acceptance.
- Version every D1 migration and test twice on disposable D1.

Owner dashboard shows users/sessions, Worker estimate, D1 size/rows, Queue
state, provider minutes, R2 bytes/objects, retention counts, Sheets lag, release
version, and last successful deployment.

## 11. External Resources

Expected:

- one Worker with Static Assets;
- production and disposable staging D1 databases;
- one transcription Queue;
- dead-letter Queue only if retries justify it;
- existing private R2 bucket;
- Workers AI binding, one scheduled trigger, Worker secrets;
- Workers Builds GitHub connection.

Do not create zone, DNS, Access, Tunnel, Pages, public R2 domain, second
Cloudflare account, Supabase, or paid Workers subscription.

## 12. Codex And Human Work

Codex inspects code/cloud state, implements, tests, deploys previews, uses
signed-in Chrome after access exists, installs secrets without printing them,
runs fake-data verification, produces reconciliation/rollback evidence, and
commits/pushes safe changes.

Human work is limited to sign-in/MFA/CAPTCHA/account consent, explicit live-data
migration and cutover approval, securely supplying a missing credential, and
exceptional archive decisions. Routine provisioning, deployment, retry,
cleanup, and Sheets sync must be automated.

## 13. Execution Batches

Do not one-shot B8. Each batch pulls current `main`, uses disposable data until
its live gate, verifies acceptance, commits, pushes, and reports external state.

### B8.0 - Contract And Capacity

Inventory routes/tables/role gates/UI consumers; define API fixtures; measure
real volume without exposing business data; build deterministic three-setter
load generator; map SQLite fields to D1.

Acceptance: every protected route has role expectation; workload model reports
all meters and reproduces plan formulas; no external resource created.

### B8.1 - Worker Foundation

Add minimal TypeScript Worker/Wrangler config, serve existing static assets,
implement safe health route, create staging D1/schema, test locally, deploy
disposable preview.

Acceptance: desktop/narrow app loads; static requests bypass Worker; health
leaks no secrets; migration is idempotent; no live data in cloud/Git.

### B8.2 - Authentication And RBAC

Port users, verifier, sessions, limits, logout, reset, disable, revocation,
capabilities, route middleware, owner admin, and role UI routing.

Acceptance: unknown/wrong/disabled/expired/revoked/cross-role requests denied;
login reaches `/`; cookie attributes and CPU benchmark pass; no real email
required.

### B8.3 - Relational Product Workflow

Port campaigns, assignments, leads, logs, follow-ups, QA, exports, and daily
aggregates; preserve setter identity/ownership; remove setter polling; return
mutation deltas.

Acceptance: three concurrent fake setters remain isolated; manager/owner totals
reconcile; 600-call load fits model; desktop/narrow UI passes.

Status: complete on disposable staging. B8.4/B8.5 now extend this baseline; B8.6 remains next.

### B8.4 - R2, Queue, Retention

Bind private R2; add authenticated streaming upload/playback, opaque keys, D1
metadata, queue jobs, retention state machine, Keep, cleanup, and storage gate.

Acceptance: remote real fake upload/playback/denial pass; interrupted upload
cannot fabricate metadata; pending transcript protects audio; cleanup preserves
log/transcript; fake objects removed.

Status: complete on disposable staging. See
[B8.4/B8.5 implementation note](HOSTED_MULTI_SETTER_B8_4_B8_5_IMPLEMENTATION.md).

### B8.5 - Transcription And Sheets

Add Workers AI, Groq overflow, usage accounting, deferred requeue, incremental
Sheets sync, secret installation, and failure dashboards.

Acceptance: each provider handles fake audio; quota defers safely; Sheets is
idempotent; no secret leaks; measured three-setter minutes fit or cutover denied.

Status: complete on disposable staging. B8.6 migration and canary is next.

### B8.6 - Migration And Canary

Back up SQLite; export allowed rows; reset cloud passwords; migrate relational
state and only eligible retained audio; reconcile counts/checksums/assignments/
KPIs/storage; run owner/manager/three-setter canary.

Human gate: explicit approval after reconciliation and before live upload.

Acceptance: differences are zero or approved; live role/ownership checks pass;
no paths/secrets leak; backup restore demonstrated; local B7 remains rollback.

### B8.7 - Cutover And Operations

Promote accepted Worker, verify GitHub deployment, run full smoke, stop ngrok,
install runbooks/dashboard, and retain local snapshot read-only through rollback
window.

Human gate: explicit approval of exact production URL and cutover report.

Acceptance: app works with PCs/Python/ngrok off; one URL serves all roles;
free-tier gates active; prior Worker rollback demonstrated; no blocker remains.

## 14. Verification And Cutover Evidence

Every applicable batch covers login/session lifecycle, direct role denial,
setter ownership, manager/owner controls, forged IDs, private R2, retention
invariant, provider failure/defer/recovery, Sheets idempotency, cache headers,
desktop/narrow browser QA, secret/path/data leakage, and exact load telemetry.

Cutover requires:

1. Successful build from current `main`.
2. Disposable D1 migration/restore proof.
3. Three-role browser assertions.
4. Three-setter concurrent load report.
5. Real private-R2 fake lifecycle.
6. Provider-minute and quota-defer proof.
7. Sheets idempotency proof.
8. Live migration reconciliation.
9. Host-PC-off production smoke.
10. Previous Worker version rollback.
11. Final resource inventory and free-tier usage.

## 15. Model And Tool Routing

- Strongest reasoning only for B8.0 architecture freeze, B8.6 migration review,
  and B8.7 completion audit.
- High reasoning for scoped implementation; Ultra is unnecessary for routine
  route ports and test fixes.
- CCE before broad source reads; Graphify for architecture paths.
- Ponytail full: one Worker, native bindings, no speculative services.
- Recheck official limits immediately before dependent batch.
- Chrome/computer control for signed-in Cloudflare/GitHub work.
- One execution conversation per batch; never combine migration and cutover in
  one unattended run.

Handoff template:

```text
Work on VoiceCake B8.<N> only using
HOSTED_MULTI_SETTER_B8_EXECUTION_PLAN.md as authoritative contract. Read
AGENTS.md, pull latest main, run CCE recall/search, and use Graphify for paths.
Preserve B0-B7 behavior. Use Ponytail full and smallest safe implementation.
Use disposable data until explicit live gate. Verify every acceptance item,
inspect git status for protected files, commit and push safe changes, and report
commit, tests, external resources, free-tier usage, rollback, and next gate. Do
not begin next batch.
```

## 16. Definition Of Done

B8 is complete only when production uses Cloudflare and works with local PCs,
Python, and ngrok off; one URL serves all roles; remote permissions pass;
manager/owner parity is accepted; private recordings and transcription/
retention work; Sheets is incremental and recoverable; migration reconciles and
rollback is demonstrated; repository/backend secrets/local data remain
unavailable to setters; measured three-setter use fits every free gate; no paid
plan/domain/ngrok/second account is required; routine operations need no manual
owner work; and every safe batch is committed and pushed.

Browser-delivered HTML/CSS/JavaScript is inherently inspectable. Source
protection means setters do not receive repository, backend code, database,
credentials, local data, or deployment access.

## 17. Sources Checked

Official sources checked 2026-07-10:

- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- https://developers.cloudflare.com/d1/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/r2/pricing/
- https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- https://developers.cloudflare.com/r2/buckets/cors/
- https://developers.cloudflare.com/queues/platform/pricing/
- https://developers.cloudflare.com/queues/platform/limits/
- https://developers.cloudflare.com/workers-ai/platform/pricing/
- https://console.groq.com/docs/rate-limits
- https://console.groq.com/docs/speech-to-text
- https://developers.google.com/workspace/sheets/api/limits
- https://developers.google.com/identity/protocols/oauth2/service-account
- https://developers.cloudflare.com/workers/ci-cd/builds/
- https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/
- https://developers.cloudflare.com/workers/observability/logs/workers-logs/

Recheck limits before B8.1, B8.5, and B8.7. Planning values never override
current provider dashboards or official documentation.
