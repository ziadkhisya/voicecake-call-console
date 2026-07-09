# VoiceCake B0/B1 Implementation Note

Scope: local-only B0/B1 security baseline. No Cloudflare, public hosting, R2, D1, Workers, or live test identities.

## Preflight

- SQLite snapshot created with SQLite backup API before migration, plus schema-adjacent local settings. Backup stays under ignored local data.
- `.gitignore` ignores local backup folders, runtime data, recordings, transcripts, exports, and secrets.
- Disposable tests use only `*.voicecake.test` identities and a disposable campaign.

## Route Inventory And Gates

| Capability | Required role |
| --- | --- |
| Local configuration | owner, manager, setter; setter response is redacted |
| Leads, campaigns, logs, recordings, transcripts, KPIs, Sheets status, exports | manager or owner |
| Recording/audio and transcript access by a setter | only that setter's owned log/job |
| Call-log and recording upload | authenticated owner, manager, or setter |
| Transcription/provider settings, local file-open actions, user management, recording deletion | owner only |
| Imports, lead deletion/reset, campaign changes, QA reviews, manual transcription, Sheets runs | manager or owner |

File-serving routes are also gated: transcript download, recording audio, CSV/XLSX/console exports, and static-path traversal is rejected outside `static/`.

Unknown API routes default to owner-only until explicitly classified.

## Schema Migration

`ensure_database()` applies idempotent B1 migration:

- `users`: local identity, role, active/disabled state.
- `audit_events`: actor, event, target, JSON detail, timestamp.
- Nullable owner columns: `campaigns.assigned_user_id`, `call_logs.setter_user_id`, and `transcription_jobs.setter_user_id`.
- Indexes for assignment/owner lookups and audit lookups.

No users, campaigns, or call data are seeded into live SQLite. Existing rows stay nullable and invisible to setter-owned resource routes.

## Identity Boundary

Loopback requests retain a local owner fallback only while local development is enabled. A forwarded request or access token does not receive that fallback. No email header is trusted. External identity is denied unless a verified Access-token validator is installed in the later protected-hosting batch.

## Audit Coverage

Events cover user creation, role/status changes, denied access, exports, settings changes, imports, Sheets-sync triggers, destructive actions, and local file-open actions.

## Restore Procedure

Use only a verified ignored backup if migration integrity fails:

1. Stop VoiceCake writes.
2. Preserve failed database evidence.
3. Replace local SQLite database with the validated backup copy.
4. Run `PRAGMA integrity_check` on restored database before restarting app.
5. Revert B1 code only if needed; never apply ad hoc rollback SQL to live data.

## B6/B7 Retention Boundary

This batch does not add or trigger recording deletion. Future B6/B7 implementation must use documented retention policy, permission checks, successful-transcription precondition, and audit events before any audio deletion.
