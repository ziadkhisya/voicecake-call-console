-- Lead pool: every imported lead lives here; campaigns copy from it into
-- campaign_leads. lead_id keeps the desktop format "<sheet name>::<row number>".
CREATE TABLE IF NOT EXISTS leads (
  lead_id TEXT PRIMARY KEY,
  sheet_name TEXT NOT NULL,
  row_number INTEGER NOT NULL,
  business_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  phone_dial TEXT NOT NULL DEFAULT '',
  phone_type TEXT NOT NULL DEFAULT '',
  phones_json TEXT NOT NULL DEFAULT '[]',
  decision_maker_name TEXT NOT NULL DEFAULT '',
  decision_maker_role TEXT NOT NULL DEFAULT '',
  decision_makers_json TEXT NOT NULL DEFAULT '[]',
  category TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  google_rating TEXT NOT NULL DEFAULT '',
  rating_number REAL,
  review_count INTEGER,
  google_maps_url TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  raw_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_leads_sheet_row ON leads(sheet_name, row_number);
CREATE INDEX IF NOT EXISTS idx_leads_category ON leads(category);
