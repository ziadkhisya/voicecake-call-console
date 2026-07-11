ALTER TABLE users ADD COLUMN supervisor_user_id TEXT NOT NULL DEFAULT '';
ALTER TABLE campaigns ADD COLUMN manager_user_id TEXT NOT NULL DEFAULT '';

CREATE TABLE users_hierarchy (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'director', 'manager', 'setter')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
  credential_verifier TEXT NOT NULL DEFAULT '',
  supervisor_user_id TEXT NOT NULL DEFAULT ''
);

INSERT INTO users_hierarchy
  (id, email, display_name, role, status, created_at, updated_at, username, credential_verifier, supervisor_user_id)
SELECT id, email, display_name, role, status, created_at, updated_at, username, credential_verifier, supervisor_user_id
FROM users;

CREATE TABLE user_sessions_hierarchy (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users_hierarchy(id) ON DELETE CASCADE
);

INSERT INTO user_sessions_hierarchy (id, token_hash, user_id, created_at, expires_at, last_seen_at)
SELECT id, token_hash, user_id, created_at, expires_at, last_seen_at
FROM user_sessions;

DROP TABLE user_sessions;
DROP TABLE users;
ALTER TABLE users_hierarchy RENAME TO users;
ALTER TABLE user_sessions_hierarchy RENAME TO user_sessions;

CREATE UNIQUE INDEX idx_users_username_unique
  ON users(username COLLATE NOCASE) WHERE username <> '';
CREATE UNIQUE INDEX idx_users_single_owner
  ON users(role) WHERE role = 'owner';
CREATE INDEX idx_users_supervisor_role
  ON users(supervisor_user_id, role, status);
CREATE INDEX idx_user_sessions_user_expires
  ON user_sessions(user_id, expires_at);
CREATE INDEX idx_campaigns_manager
  ON campaigns(manager_user_id, start_date);

UPDATE users
SET supervisor_user_id = (
  SELECT id FROM users WHERE role = 'manager' AND status = 'active' ORDER BY created_at, id LIMIT 1
)
WHERE role = 'setter' AND supervisor_user_id = '';

UPDATE campaigns
SET manager_user_id = (
  SELECT id FROM users WHERE role = 'manager' AND status = 'active' ORDER BY created_at, id LIMIT 1
)
WHERE manager_user_id = '';
