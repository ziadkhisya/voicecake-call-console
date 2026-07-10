CREATE INDEX IF NOT EXISTS idx_campaign_leads_priority_position
  ON campaign_leads(priority_score DESC, position, lead_id);
