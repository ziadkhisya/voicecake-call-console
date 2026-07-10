PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'setter')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
  credential_verifier TEXT NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique
  ON users(username COLLATE NOCASE) WHERE username <> '';

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_expires
  ON user_sessions(user_id, expires_at);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  event_type TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL DEFAULT '',
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_events_actor_created
  ON audit_events(actor_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_events_target_created
  ON audit_events(target_type, target_id, created_at);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  daily_target INTEGER NOT NULL DEFAULT 0,
  total_target INTEGER NOT NULL DEFAULT 0,
  filters_json TEXT DEFAULT '{}',
  selected_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  assigned_user_id TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_campaigns_assigned_user ON campaigns(assigned_user_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_dates ON campaigns(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);

CREATE TABLE IF NOT EXISTS campaign_leads (
  campaign_id TEXT NOT NULL,
  lead_id TEXT NOT NULL,
  sheet_name TEXT,
  row_number INTEGER,
  business_name TEXT,
  phone TEXT,
  decision_maker_name TEXT DEFAULT '',
  decision_maker_role TEXT DEFAULT '',
  decision_makers_json TEXT DEFAULT '[]',
  phone_type TEXT,
  priority_score INTEGER DEFAULT 0,
  position INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (campaign_id, lead_id)
);

CREATE INDEX IF NOT EXISTS idx_campaign_leads_campaign
  ON campaign_leads(campaign_id, position);

CREATE TABLE IF NOT EXISTS call_logs (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  lead_id TEXT NOT NULL,
  sheet_name TEXT,
  row_number INTEGER,
  business_name TEXT,
  category TEXT,
  address TEXT,
  phone TEXT,
  decision_maker_name TEXT DEFAULT '',
  decision_maker_role TEXT DEFAULT '',
  decision_makers_json TEXT DEFAULT '[]',
  website TEXT,
  google_rating TEXT,
  google_maps_url TEXT,
  outcome TEXT NOT NULL,
  outcome_label TEXT,
  notes TEXT,
  callback_at TEXT,
  callback_timezone TEXT DEFAULT '',
  meeting_at TEXT,
  duration_sec INTEGER,
  campaign_id TEXT DEFAULT '',
  metadata_json TEXT DEFAULT '{}',
  setter_user_id TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_call_logs_campaign_id ON call_logs(campaign_id);
CREATE INDEX IF NOT EXISTS idx_call_logs_created_at ON call_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_call_logs_lead_id ON call_logs(lead_id);
CREATE INDEX IF NOT EXISTS idx_call_logs_outcome ON call_logs(outcome);
CREATE INDEX IF NOT EXISTS idx_call_logs_setter_user ON call_logs(setter_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_call_logs_sheet_name ON call_logs(sheet_name);

CREATE TABLE IF NOT EXISTS lead_annotations (
  lead_id TEXT PRIMARY KEY,
  tags_json TEXT DEFAULT '[]',
  priority TEXT DEFAULT '',
  next_action TEXT DEFAULT '',
  next_action_at TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lead_annotations_next_action
  ON lead_annotations(next_action);

CREATE TABLE IF NOT EXISTS lead_status (
  lead_id TEXT PRIMARY KEY,
  sheet_name TEXT,
  row_number INTEGER,
  business_name TEXT,
  phone TEXT,
  decision_maker_name TEXT DEFAULT '',
  decision_maker_role TEXT DEFAULT '',
  decision_makers_json TEXT DEFAULT '[]',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_outcome TEXT,
  last_outcome_label TEXT,
  last_called_at TEXT,
  callback_at TEXT,
  callback_timezone TEXT DEFAULT '',
  meeting_at TEXT,
  recording_path TEXT,
  recording_file TEXT,
  notes TEXT,
  terminal INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lead_status_last_outcome ON lead_status(last_outcome);
CREATE INDEX IF NOT EXISTS idx_lead_status_terminal ON lead_status(terminal);

CREATE TABLE IF NOT EXISTS log_reviews (
  log_id TEXT PRIMARY KEY,
  qa_status TEXT DEFAULT '',
  qa_notes TEXT DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_log_reviews_qa_status ON log_reviews(qa_status);

CREATE TABLE IF NOT EXISTS recording_objects (
  id TEXT PRIMARY KEY,
  log_id TEXT NOT NULL DEFAULT '',
  storage_provider TEXT NOT NULL DEFAULT 'local',
  object_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  duration_sec INTEGER,
  retention_status TEXT NOT NULL DEFAULT 'temporary',
  delete_after TEXT NOT NULL DEFAULT '',
  retention_reason TEXT NOT NULL DEFAULT '',
  retention_updated_at TEXT NOT NULL DEFAULT '',
  retention_updated_by_user_id TEXT NOT NULL DEFAULT '',
  audit_metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_recording_objects_log ON recording_objects(log_id);
CREATE INDEX IF NOT EXISTS idx_recording_objects_retention
  ON recording_objects(retention_status, delete_after);

CREATE TABLE IF NOT EXISTS recording_reviews (
  recording_key TEXT PRIMARY KEY,
  review_status TEXT DEFAULT '',
  review_notes TEXT DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_recording_reviews_status ON recording_reviews(review_status);

CREATE TABLE IF NOT EXISTS recording_uploads (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  lead_id TEXT NOT NULL,
  setter_user_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  log_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_recording_uploads_campaign_lead
  ON recording_uploads(campaign_id, lead_id);
CREATE INDEX IF NOT EXISTS idx_recording_uploads_setter
  ON recording_uploads(setter_user_id, created_at);

CREATE TABLE IF NOT EXISTS transcription_jobs (
  id TEXT PRIMARY KEY,
  recording_key TEXT NOT NULL UNIQUE,
  log_id TEXT DEFAULT '',
  lead_id TEXT DEFAULT '',
  object_key TEXT NOT NULL,
  outcome TEXT DEFAULT '',
  outcome_label TEXT DEFAULT '',
  duration_sec INTEGER,
  provider TEXT DEFAULT '',
  model TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued',
  skip_reason TEXT DEFAULT '',
  error TEXT DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  transcript_text TEXT DEFAULT '',
  segments_json TEXT DEFAULT '[]',
  transcript_path TEXT DEFAULT '',
  json_path TEXT DEFAULT '',
  srt_path TEXT DEFAULT '',
  vtt_path TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT DEFAULT '',
  setter_user_id TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_transcription_jobs_lead_id ON transcription_jobs(lead_id);
CREATE INDEX IF NOT EXISTS idx_transcription_jobs_log_id ON transcription_jobs(log_id);
CREATE INDEX IF NOT EXISTS idx_transcription_jobs_setter_user
  ON transcription_jobs(setter_user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_transcription_jobs_status
  ON transcription_jobs(status, updated_at);

CREATE TABLE IF NOT EXISTS schema_migrations (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key_hash TEXT PRIMARY KEY,
  failure_count INTEGER NOT NULL DEFAULT 0,
  window_started_at INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_updated_at
  ON auth_rate_limits(updated_at);
