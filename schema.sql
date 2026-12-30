-- DoseCue Smart Pillbox — Turso (libSQL / SQLite) Schema
-- Run via Turso CLI (`turso db shell <db-name> < schema.sql`)
-- or click "Save & Test Connection" inside Settings -> Turso Cloud Sync.

CREATE TABLE IF NOT EXISTS users (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'guardian',
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (email)
);

CREATE TABLE IF NOT EXISTS patients (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  age INTEGER,
  relation TEXT NOT NULL DEFAULT 'Self',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, id)
);

CREATE TABLE IF NOT EXISTS guardians (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  relation TEXT NOT NULL DEFAULT 'Parent / Guardian',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  notify_missed INTEGER NOT NULL DEFAULT 1,
  notify_refill INTEGER NOT NULL DEFAULT 1,
  is_primary INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, id)
);

CREATE TABLE IF NOT EXISTS schedules (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  patient_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  dosage TEXT NOT NULL DEFAULT '',
  compartment INTEGER NOT NULL,
  time TEXT NOT NULL,
  days_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
  instructions TEXT NOT NULL DEFAULT '',
  remaining_pills INTEGER NOT NULL DEFAULT 30,
  refill_threshold INTEGER NOT NULL DEFAULT 7,
  pills_per_dose INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, id)
);

CREATE TABLE IF NOT EXISTS dose_logs (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  patient_id TEXT NOT NULL DEFAULT '',
  schedule_id TEXT NOT NULL,
  medication_name TEXT NOT NULL,
  dosage TEXT NOT NULL DEFAULT '',
  compartment INTEGER NOT NULL,
  scheduled_date TEXT NOT NULL,
  scheduled_time TEXT NOT NULL,
  status TEXT NOT NULL,
  action_time TEXT,
  snooze_count INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'app',
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, id)
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  compartment INTEGER,
  schedule_id TEXT,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, id)
);

CREATE TABLE IF NOT EXISTS app_settings (
  household_id TEXT NOT NULL DEFAULT 'default',
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, key)
);

CREATE INDEX IF NOT EXISTS idx_dose_logs_date
  ON dose_logs (household_id, scheduled_date DESC);

CREATE INDEX IF NOT EXISTS idx_alerts_created
  ON alerts (household_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_users_household
  ON users (household_id);
