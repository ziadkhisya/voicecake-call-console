# VoiceCake B6 Implementation Note

Scope: local recording metadata and retention controls. No R2, D1, Workers, queue migration, or cloud storage changes.

## Storage Metadata

`recording_objects` is an additive SQLite table. It stores local-provider metadata using only a safe path relative to `VoiceCake_Data/recordings/`:

- provider, object key, MIME type, byte size, and duration;
- retention state, deletion deadline, reason, and last decision actor/time;
- JSON audit metadata plus durable `audit_events` rows.

Existing recordings are not bulk-backfilled, marked, or deleted. New uploads get metadata immediately; a linked legacy recording is added only when a B6 operation explicitly touches it.

## Retention Policy

After transcript file and SQLite text persistence both succeed:

- keep audio for decision-maker, manager, or gatekeeper calls longer than 120 seconds;
- otherwise mark it `delete_pending` with a due deadline;
- leave audio `temporary` when transcription is queued, skipped, failed, or cannot persist.

No recording is removed by transcription code. Owner/manager can set a `keep` override; every automatic or manual keep/delete decision writes an audit event. Completed transcript text remains after audio deletion.

## Owner Cleanup

`POST /api/recording-retention-cleanup` is owner-only. `dryRun: true` returns safe object-key report without mutation. Execution requires `dryRun: false` and `confirm: true`; it deletes only due local objects through the recordings-root guard. No batch process runs automatically.

## Verification

Disposable B6 tests cover qualified/unqualified recordings, exact 120-second boundary, failed-transcription protection, manager keep override, dry-run then confirmed fake-file cleanup, audit events, own-recording playback, and setter denial for retention routes.
