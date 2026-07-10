# VoiceCake B8.3 Implementation Note

Scope: disposable staging Worker `voicecake-b8-staging` and existing D1
`voicecake-b8-staging-db`. No local Python, live data, media storage, R2,
Queue, transcription, Sheets, migration, or production route changed.

## Changed Behavior

- D1 now serves scoped campaigns, campaign leads, lead status/annotations,
  follow-ups, call logs, manager QA, KPI options/aggregates, and manager CSV
  exports.
- Setter identity comes only from session. Setter reads and mutations require
  assigned campaign plus lead membership; owner/manager retain authorized
  cross-setter access.
- Call-log mutations return log, updated lead/state, campaign progress, KPI
  delta, and next-work slot. Setter console no longer polls every 15 seconds;
  visible owner/manager refresh is capped at one minute.
- All media, recording, retention, transcription, Queue, and Sheets routes
  remain authorization-gated `501 not_implemented` at B8.4+ boundary.

## D1 Migration And Rollback

`cloudflare/migrations/0002_b8_3_workflow.sql` adds daily KPI aggregate rows
and indexes for setter/day, campaign/day, campaign lead, sheet, and status
queries. `0003_b8_3_preview_index.sql` indexes bounded campaign previews.
Wrangler migration ledger makes repeated applies safe.

Rollback Worker with `pnpm exec wrangler rollback <previous-version-id>`.
The additive migration is retained; prior B8.2 Worker ignores it safely.

## API And Verification

Current API names stay in committed contract. CSV exports use native Worker
response generation; `/api/export/updated.xlsx` returns a CSV download because
no XLSX dependency exists in staging.

Local verification covers migrations applied twice, three fake setter isolation,
forged setter identity, manager QA/exports, D1 daily totals, role denial, and
authorized/unauthorized B8.4 boundaries. Staging URL:
`https://voicecake-b8-staging.lakhsadi10.workers.dev`.

Free-tier telemetry remains D1/Worker only in B8.3: no Queue, R2, or AI model
is bound or consumed. B8.4 starts media only after separate approval.
