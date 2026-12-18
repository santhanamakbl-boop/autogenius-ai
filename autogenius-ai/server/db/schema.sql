-- AutoGenius AI SQLite Schema

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  manufacturer TEXT NOT NULL,
  model TEXT NOT NULL,
  generation TEXT NOT NULL,
  body_type TEXT NOT NULL,
  fuel_type TEXT NOT NULL,
  transmission TEXT NOT NULL,
  price_lakh REAL NOT NULL,
  mileage_value REAL NOT NULL,
  mileage_unit TEXT NOT NULL,
  seats INTEGER NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  highlights_json TEXT NOT NULL DEFAULT '[]',
  safety_notes TEXT NOT NULL DEFAULT 'No verified official NCAP rating loaded in sample dataset.',
  is_sample_data INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS vehicle_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL,
  image_url TEXT,
  image_type TEXT NOT NULL CHECK (
    image_type IN ('exterior', 'front', 'rear', 'side', 'interior', 'dashboard', 'seating', 'boot', 'detail')
  ),
  source_name TEXT NOT NULL,
  source_url TEXT,
  license_information TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  verification_status TEXT NOT NULL DEFAULT 'unavailable' CHECK (
    verification_status IN ('verified', 'unavailable', 'broken')
  ),
  caption TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_vehicle_images_vehicle_id ON vehicle_images(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_images_primary ON vehicle_images(vehicle_id, is_primary);

CREATE TABLE IF NOT EXISTS user_preferences (
  session_id TEXT PRIMARY KEY,
  budget_min REAL NOT NULL DEFAULT 5,
  budget_max REAL NOT NULL DEFAULT 15,
  usage_type TEXT NOT NULL DEFAULT 'mixed',
  passengers INTEGER NOT NULL DEFAULT 4,
  body_type TEXT NOT NULL DEFAULT 'Any',
  fuel_type TEXT NOT NULL DEFAULT 'Any',
  priorities_json TEXT NOT NULL DEFAULT '[]',
  weights_json TEXT NOT NULL DEFAULT '{"budget":25,"usage":20,"body":15,"fuel":10,"safety":10,"running":10,"features":10}',
  preferred_voice TEXT DEFAULT '',
  speech_rate REAL NOT NULL DEFAULT 1.0,
  language TEXT NOT NULL DEFAULT 'en-IN',
  voice_mode TEXT NOT NULL DEFAULT 'push-to-talk',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS saved_vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  vehicle_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(session_id, vehicle_id),
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS conversation_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  actions_json TEXT NOT NULL DEFAULT '[]',
  page_context_json TEXT NOT NULL DEFAULT '{}',
  provider TEXT NOT NULL DEFAULT 'local-grounded',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_conversation_session ON conversation_messages(session_id, id);
