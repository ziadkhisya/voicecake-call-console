ALTER TABLE recording_objects ADD COLUMN upload_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE recording_objects ADD COLUMN transcript_persisted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE recording_objects ADD COLUMN last_safe_error_code TEXT NOT NULL DEFAULT '';

ALTER TABLE recording_uploads ADD COLUMN upload_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE recording_uploads ADD COLUMN completed_at TEXT NOT NULL DEFAULT '';
ALTER TABLE recording_uploads ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
ALTER TABLE recording_uploads ADD COLUMN last_safe_error_code TEXT NOT NULL DEFAULT '';

ALTER TABLE transcription_jobs ADD COLUMN next_attempt_at TEXT NOT NULL DEFAULT '';
ALTER TABLE transcription_jobs ADD COLUMN deferred_until TEXT NOT NULL DEFAULT '';
ALTER TABLE transcription_jobs ADD COLUMN provider_minutes REAL NOT NULL DEFAULT 0;
ALTER TABLE transcription_jobs ADD COLUMN last_safe_error_code TEXT NOT NULL DEFAULT '';
ALTER TABLE transcription_jobs ADD COLUMN sheets_synced_at TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_recording_objects_upload_retention
  ON recording_objects(upload_status, retention_status, delete_after);
CREATE INDEX IF NOT EXISTS idx_recording_uploads_state
  ON recording_uploads(setter_user_id, upload_status, updated_at);
CREATE INDEX IF NOT EXISTS idx_transcription_jobs_deferred
  ON transcription_jobs(status, deferred_until, updated_at);

CREATE TABLE IF NOT EXISTS quota_ledger (
  resource TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quota_daily_usage (
  day TEXT NOT NULL,
  resource TEXT NOT NULL,
  value REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (day, resource)
);

INSERT OR IGNORE INTO quota_ledger (resource, value, updated_at)
  VALUES ('r2_bytes', 0, '');
INSERT OR IGNORE INTO quota_ledger (resource, value, updated_at)
  VALUES ('groq_not_before_epoch', 0, '');

CREATE TABLE IF NOT EXISTS worker_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sheet_sync_state (
  stream TEXT PRIMARY KEY,
  next_row INTEGER NOT NULL DEFAULT 2,
  last_synced_at TEXT NOT NULL DEFAULT '',
  last_safe_error_code TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO sheet_sync_state (stream, next_row, last_synced_at, last_safe_error_code, updated_at)
  VALUES ('kpi', 2, '', '', '');
INSERT OR IGNORE INTO sheet_sync_state (stream, next_row, last_synced_at, last_safe_error_code, updated_at)
  VALUES ('transcript', 2, '', '', '');

CREATE TABLE IF NOT EXISTS sheet_sync_rows (
  stream TEXT NOT NULL,
  source_id TEXT NOT NULL,
  row_number INTEGER NOT NULL,
  synced_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (stream, source_id),
  UNIQUE (stream, row_number)
);

CREATE INDEX IF NOT EXISTS idx_sheet_sync_rows_pending
  ON sheet_sync_rows(stream, synced_at, row_number);
