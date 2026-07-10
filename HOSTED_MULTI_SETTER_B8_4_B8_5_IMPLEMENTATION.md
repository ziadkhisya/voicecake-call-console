# VoiceCake B8.4 + B8.5 Implementation

Date: 2026-07-10
Status: complete on disposable staging. B8.6 migration/canary remains next.

## Resources

- Worker: `voicecake-b8-staging`, static Assets, release `b8.5-staging`.
- D1: existing `voicecake-b8-staging-db`; additive migrations `0004` and
  `0005` applied remotely.
- R2: existing private `voicecake-recordings-private`, bound only as
  `RECORDINGS`; no public domain or browser credential.
- Queue: `voicecake-b8-staging-transcription`, one Worker producer and one
  consumer; messages contain only a job UUID.
- Worker bindings: Queue, D1, private R2, Workers AI, and a `*/15 * * * *`
  schedule. Groq and Google service-account values are Worker secrets only.
- One disposable Google Sheet was used for verification, then cleared back to
  its header row; sheet and sharing remain available for B8.6.

## Delivered behavior

- Opaque, server-owned `media/<uuid>` R2 keys; authenticated stream upload and
  playback; campaign/lead/recording scope checks for setter, manager, owner.
- D1 upload, object, retention, quota, queue-lease, Sheet-cursor, and dirty-row
  state. R2 ledger warns at 7 GB and blocks retained growth at 8 GB.
- Transcript-first automatic deletion, audited manager Keep, owner dry-run then
  confirmed cleanup. Explicit deletion also terminally skips unstarted jobs.
- Queue state machine: queued, processing, done, deferred, failed, skipped;
  lease protection, bounded queue retry, schedule-based deferred requeue.
- Workers AI Whisper first under 9,500 neurons/day; Groq multipart overflow
  only after rate-limit checks; provider errors defer without deleting audio.
- D1-first, deterministic Google Sheets writes through `values:batchUpdate`.
  Dirty rows only; no full-history rewrite. Scheduled work runs requeue,
  retention, R2 reconciliation, and Sheets sync.
- Frontend uses opaque recording IDs and authenticated audio URLs; removed
  local-folder/file actions and browser-supplied provider-secret controls.

## Verification

- Migrations applied twice safely; TypeScript check passed.
- Focused Worker test passed locally; remote staging acceptance passed 227
  checks, including three-setter isolation, real private-R2 upload/playback,
  cross-setter denial, manager/owner scope, and no storage-key/path leak.
- Real disposable spoken audio completed through Workers AI and forced Groq
  overflow. A forced quota block deferred while audio remained playable, then
  completed after scheduled requeue.
- Keep override, retention dry-run, confirmed cleanup, transcript survival,
  owner deletion, R2 reconciliation, incremental Sheets write, and a second
  zero-write Sheets run passed. Fake R2 objects were deleted; Sheet rows were
  cleared and verified empty below the header.
- Browser desktop and 390px checks passed without horizontal overflow or
  console warnings/errors. Full Python suite passed: 42 tests, one skipped.

## Staging telemetry and model

Final fake-data staging snapshot: D1 913 kB; 9,006 reads and 3,318 writes in
24 hours; 413,036 rows read and 30,844 rows written. Application counters:
16 Queue messages, 0.0667 Workers AI minutes / 3.1087 neurons, 0.4 Groq
minutes / 24 seconds. Reconciled R2 ledger is 21 bytes from a preserved
pre-existing non-`media/` object; all B8 fake objects are gone.

The B8.0 model remains 600 calls/day, 12,000 D1 writes/day, 1,860 Queue
operations/day, 600 audio minutes/day, and 6.28 GB retained R2 under the
8-GB gate. Test-suite D1 row activity is validation overhead, not modeled call
traffic; counters above are actual provider use.

## Rollback and boundary

To roll back staging, return Worker traffic to preceding B8.3 deployment from
Workers deployment history, remove queue consumer, and disable auto-transcribe.
Migrations are additive; leave D1/R2 intact for inspection rather than deleting
state. No production route, custom domain, local SQLite migration, credential
migration, canary, live data, or B8.7 cutover occurred. B8.6 must separately
back up/export approved data, reset cloud credentials, migrate only eligible
retained audio, reconcile, and run canary acceptance.
