CREATE TABLE IF NOT EXISTS daily_kpi_aggregates (
  day TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  setter_user_id TEXT NOT NULL,
  outcome TEXT NOT NULL,
  call_count INTEGER NOT NULL DEFAULT 0,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  response_count INTEGER NOT NULL DEFAULT 0,
  dm_reached_count INTEGER NOT NULL DEFAULT 0,
  pitched_count INTEGER NOT NULL DEFAULT 0,
  resonated_count INTEGER NOT NULL DEFAULT 0,
  booked_count INTEGER NOT NULL DEFAULT 0,
  callback_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, campaign_id, setter_user_id, outcome)
);

CREATE INDEX IF NOT EXISTS idx_daily_kpi_setter_day
  ON daily_kpi_aggregates(setter_user_id, day);
CREATE INDEX IF NOT EXISTS idx_daily_kpi_campaign_day
  ON daily_kpi_aggregates(campaign_id, day);
CREATE INDEX IF NOT EXISTS idx_campaign_leads_lead
  ON campaign_leads(lead_id);
CREATE INDEX IF NOT EXISTS idx_campaign_leads_sheet
  ON campaign_leads(sheet_name, lead_id);
CREATE INDEX IF NOT EXISTS idx_lead_status_updated
  ON lead_status(updated_at);
