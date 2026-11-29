CREATE TABLE IF NOT EXISTS fantasy_accounts (id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,username TEXT COLLATE NOCASE UNIQUE,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fantasy_sessions (token_hash TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES fantasy_accounts(id),expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fantasy_codes (email TEXT PRIMARY KEY,salt TEXT NOT NULL,code_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS fantasy_rate_limits (key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,count INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fantasy_drafts (account_id TEXT NOT NULL REFERENCES fantasy_accounts(id),race_date TEXT NOT NULL,selected_json TEXT NOT NULL,watched_json TEXT NOT NULL,revision INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(account_id,race_date));
CREATE INDEX IF NOT EXISTS fantasy_session_expiry ON fantasy_sessions(expires_at);
