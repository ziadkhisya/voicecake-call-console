ALTER TABLE transcription_jobs ADD COLUMN processing_lease TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_transcription_jobs_lease
  ON transcription_jobs(status, processing_lease, updated_at);
