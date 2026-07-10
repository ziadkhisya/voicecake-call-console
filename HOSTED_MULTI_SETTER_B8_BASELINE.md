# VoiceCake B8.0 Contract And Capacity Baseline

Date: 2026-07-10
Status: B8.0 acceptance evidence. No Cloudflare resource or live migration was
created.

Authoritative inputs:

- [B8 execution plan](HOSTED_MULTI_SETTER_B8_EXECUTION_PLAN.md)
- [machine-readable contract](HOSTED_MULTI_SETTER_B8_CONTRACT.json)
- [baseline tool](tools/voicecake_b8_baseline.py)
- [focused tests](tests/test_b8_baseline.py)

## 1. Scope Completed

B8.0 froze current behavior before cloud implementation:

- exact API method/path/role registry;
- public API routes;
- actual GET/POST handler coverage;
- static JavaScript consumers for every API path;
- role-aware page contract;
- critical request/response flow fixtures;
- disposable current SQLite schema;
- complete SQLite-to-D1 table and field disposition map;
- deterministic three-setter, 600-call fake workload;
- free-tier formulas, guards, and active-setter ceilings;
- read-only private measurement that emits numeric aggregates only.

Out of scope and unchanged:

- Cloudflare Worker, D1, Queue, Workers AI, bindings, secrets, and CI/CD;
- existing R2 bucket configuration and objects;
- ngrok and local runtime;
- live database rows, recordings, transcripts, settings, and credentials.

## 2. API And Role Contract

Source contract results:

| Item | Count | Result |
|---|---:|---|
| Protected API routes | 50 | Every route has explicit roles |
| Public API routes | 2 | Login and logout only |
| Exact GET/POST handlers | 52 | All registered |
| Missing handler registrations | 0 | Pass |
| Registered routes without handler | 0 | Pass |
| Role-aware pages | 8 | Owner/manager/setter surfaces frozen |
| Critical API flows | 8 | Request, response, and invariant frozen |

The B8.0 test derives handlers from `do_GET` and `do_POST` and compares them to
`API_ROUTE_ROLES` plus `PUBLIC_API_ROUTES`. A future exact `/api/*` handler
without a declared role contract fails the committed-contract test.

The contract records static JavaScript files that reference each path. B8 ports
can therefore trace backend changes to actual UI consumers instead of guessing
from page names.

## 3. SQLite-To-D1 Map

Disposable schema generation loaded `app.py` with an isolated empty data root,
ran every current migration, and inspected SQLite metadata. It did not open the
live database.

| Source table | D1 target | Disposition |
|---|---|---|
| `audit_events` | `audit_events` | Port |
| `call_logs` | `call_logs` | Port |
| `campaign_leads` | `campaign_leads` | Port |
| `campaigns` | `campaigns` | Port |
| `lead_annotations` | `lead_annotations` | Port |
| `lead_status` | `lead_status` | Port |
| `log_reviews` | `log_reviews` | Port |
| `recording_objects` | `recording_objects` | Adapt to R2 |
| `recording_reviews` | `recording_reviews` | Port |
| `recording_uploads` | `recording_uploads` | Adapt to R2 |
| `schema_meta` | `schema_migrations` | Replace |
| `transcription_jobs` | `transcription_jobs` | Adapt to Queue/R2 |
| `user_sessions` | `user_sessions` | Recreate; never migrate sessions |
| `users` | `users` | Adapt; explicitly reset cloud credentials |

All 14 current tables are mapped. Contract includes every column, type,
nullability, default, primary key, source index, target field, and transform.
Local recording paths are dropped or resolved to object keys. Local password
hashes and active sessions are never silently copied.

## 4. Private Aggregate Measurement

Measurement command opened current SQLite in read-only URI mode. Output contains
no dates, IDs, names, phone numbers, outcomes, transcript text, paths, or
credentials.

| Metric | Observed value |
|---|---:|
| Call logs | 469 |
| Active days represented | 9 |
| Average calls/active day | 52.11 |
| P95 calls/active day | 71 |
| Average call duration | 54.93 seconds |
| Calls with recording reference | 149 |
| Recorded fraction of calls | 31.77% |
| Average recorded-call duration | 99.53 seconds |
| Average recorded audio/active day | 27.46 minutes |
| P95 recorded audio/active day | 53.42 minutes |
| Recordings over two minutes | 35 |
| Over-two-minute fraction of recordings | 23.49% |
| Over-two-minute fraction of all calls | 7.46% |
| Completed transcription jobs | 149 |
| Stored transcript bytes | 151,704 |
| Recording files | 149 |
| Recording bytes | 186,615,201 |
| Average recording bytes | 1,252,451, about 1.19 MB |

The over-two-minute measurement is an upper bound for retained audio because
the final rule also requires an approved contact type or audited Keep override.
Current `recording_objects` rows are empty, so B8.0 does not pretend that table
proves cloud retention history.

## 5. Three-Setter Capacity

Production planning remains `3 setters * 200 calls = 600 calls/day`.

### Conservative Envelope

Assumes every call uploads/transcribes 60 seconds and 10% of recordings remain
for 90 days.

| Meter | Daily/monthly estimate | Result |
|---|---:|---|
| Worker requests | 2,300/day | Pass |
| D1 charged writes | 12,000/day | Pass |
| Queue operations | 1,860/day | Pass |
| R2 Class A | 18,000/month | Pass |
| Audio transcription | 600 minutes/day | Pass with combined providers |
| Retained R2 storage | 6.28 GB | Pass 8-GB guard |

Workers AI supplies about 214.45 minutes/day and Groq Free supplies 480
minutes/day, for about 694.45 combined. Conservative envelope has about 94.45
minutes/day reserve. It does not fit Workers AI alone.

### Observed-Behavior Extrapolation

Uses 31.77% recorded calls, 99.53 seconds/recording, 23.49% retained recordings,
and 1.19 MB/recording, while still assuming 600 total calls/day.

| Meter | Estimate | Result |
|---|---:|---|
| Recording jobs | 190.62/day | Pass |
| Effective recorded audio | 31.62 seconds/completed call | Pass 60-second gate |
| Queue operations | 591/day | Pass |
| R2 Class A | 5,719/month | Pass |
| Audio transcription | 316.21 minutes/day | Pass combined providers |
| Retained R2 storage, 90 days | 4.68 GB | Pass 8-GB guard |

Observed P95 workload scaled to three equivalent setters is about 213 calls and
160.26 recorded audio minutes/day. That fits Workers AI alone, but the 600-call
growth scenario still requires Groq overflow.

### Active-Setter Ceilings At Observed Behavior

| Meter | Modeled ceiling at 200 calls/setter/day |
|---|---:|
| Worker requests | 198 setters |
| D1 writes | 25 setters |
| Queue 9,000-operation guard | 14 setters |
| Combined transcription | 6 setters |
| R2 8-GB/90-day guard | 5 setters |

These are independent mathematical ceilings, not authorization to activate that
many setters. Initial hard gate remains three. Raise it only after seven days of
production telemetry and a new complete capacity run.

## 6. Deterministic Workload

Generator creates 600 fake events with:

- exactly three fake setter IDs;
- one fake campaign per setter;
- 600 unique fake event and lead IDs;
- deterministic outcomes, durations, bytes, and retention flags;
- no live names, phones, customer data, paths, or credentials.

Fixture is generated into a disposable path during tests; 600-event output is
not committed.

## 7. Commands

```powershell
& "C:\Users\lakhs\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" `
  "tools\voicecake_b8_baseline.py" contract `
  --output "HOSTED_MULTI_SETTER_B8_CONTRACT.json"

& "C:\Users\lakhs\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" `
  "tools\voicecake_b8_baseline.py" capacity

& "C:\Users\lakhs\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" `
  -m unittest -v tests.test_b8_baseline
```

Read-only private aggregates, never commit output:

```powershell
& "C:\Users\lakhs\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" `
  "tools\voicecake_b8_baseline.py" measure `
  --db "VoiceCake Call Console\VoiceCake_Data\voicecake.sqlite3" `
  --recordings "VoiceCake Call Console\VoiceCake_Data"
```

## 8. B8.0 Acceptance

- Every current protected route has owner/manager/setter expectation: **pass**.
- Every current exact API handler is registered: **pass, 52/52**.
- Every current SQLite table/field has D1 disposition: **pass, 14/14**.
- Workload reports Worker, D1, Queue, R2, AI, and Sheets inputs: **pass**.
- Formulas reproduce plan values: **pass**.
- Aggregate reader proves no private value leakage in fixture test: **pass**.
- Deterministic three-setter workload is isolated and unique: **pass**.
- External Cloudflare resources created or changed: **none**.
- Live data written or migrated: **none**.

## 9. Next Gate

B8.1 may create only disposable staging foundation from the authoritative B8
plan: one minimal Worker preview, Static Assets, safe health route, staging D1,
initial schema, and local/remote disposable verification. Do not install live
business data, production credentials, R2 binding, Queue, Workers AI, Sheets,
or production routing in B8.1.
