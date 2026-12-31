import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = DatabaseSync;

// Every tenant-owned table carries agency_id and every query in app.ts is scoped by it.
const MIGRATIONS: string[] = [`CREATE TABLE agencies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'ILS',
  about TEXT NOT NULL DEFAULT '', default_commission_pct REAL NOT NULL DEFAULT 2,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agency_id INTEGER NOT NULL REFERENCES agencies(id),
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agency_id INTEGER NOT NULL REFERENCES agencies(id),
  name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', share_pct INTEGER NOT NULL DEFAULT 50,
  active INTEGER NOT NULL DEFAULT 1, search_key TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agency_id INTEGER NOT NULL REFERENCES agencies(id),
  agent_id INTEGER REFERENCES agents(id), title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'apartment', deal_type TEXT NOT NULL DEFAULT 'sale',
  city TEXT NOT NULL DEFAULT '', area TEXT NOT NULL DEFAULT '',
  price_minor INTEGER NOT NULL DEFAULT 0, area_m2 REAL NOT NULL DEFAULT 0,
  rooms INTEGER NOT NULL DEFAULT 0, bathrooms INTEGER NOT NULL DEFAULT 0,
  floor INTEGER, description TEXT NOT NULL DEFAULT '', gradient INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'available', search_key TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agency_id INTEGER NOT NULL REFERENCES agencies(id),
  agent_id INTEGER REFERENCES agents(id), name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', budget_minor INTEGER NOT NULL DEFAULT 0,
  pre_approved INTEGER NOT NULL DEFAULT 0, timeline TEXT NOT NULL DEFAULT 'unknown',
  source TEXT NOT NULL DEFAULT 'walk_in', stage TEXT NOT NULL DEFAULT 'new',
  interested_city TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  last_contact_on TEXT, search_key TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE viewings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agency_id INTEGER NOT NULL REFERENCES agencies(id),
  listing_id INTEGER NOT NULL REFERENCES listings(id), lead_id INTEGER NOT NULL REFERENCES leads(id),
  agent TEXT NOT NULL DEFAULT '', date TEXT NOT NULL, start_time TEXT NOT NULL DEFAULT '11:00',
  duration_min INTEGER NOT NULL DEFAULT 45, status TEXT NOT NULL DEFAULT 'scheduled',
  feedback TEXT NOT NULL DEFAULT '', rating INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agency_id INTEGER NOT NULL REFERENCES agencies(id),
  listing_id INTEGER NOT NULL REFERENCES listings(id), lead_id INTEGER NOT NULL REFERENCES leads(id),
  amount_minor INTEGER NOT NULL DEFAULT 0, by_party TEXT NOT NULL DEFAULT 'buyer',
  status TEXT NOT NULL DEFAULT 'pending', note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE deals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agency_id INTEGER NOT NULL REFERENCES agencies(id),
  listing_id INTEGER NOT NULL REFERENCES listings(id), lead_id INTEGER NOT NULL REFERENCES leads(id),
  agent_id INTEGER REFERENCES agents(id), price_minor INTEGER NOT NULL DEFAULT 0,
  commission_pct REAL NOT NULL DEFAULT 2, commission_minor INTEGER NOT NULL DEFAULT 0,
  agent_minor INTEGER NOT NULL DEFAULT 0, agency_minor INTEGER NOT NULL DEFAULT 0,
  down_payment_minor INTEGER NOT NULL DEFAULT 0, months INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'closed', closed_on TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE deal_installments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agency_id INTEGER NOT NULL,
  deal_id INTEGER NOT NULL REFERENCES deals(id), seq INTEGER NOT NULL,
  due_date TEXT NOT NULL, amount_minor INTEGER NOT NULL, paid_minor INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_listings_agency ON listings(agency_id, status, city);
CREATE INDEX idx_leads_agency ON leads(agency_id, stage);
CREATE INDEX idx_viewings_agency ON viewings(agency_id, date);
CREATE INDEX idx_offers_agency ON offers(agency_id, listing_id);
CREATE INDEX idx_deals_agency ON deals(agency_id, agent_id);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agency_id INTEGER NOT NULL,
  channel TEXT NOT NULL DEFAULT 'log', recipient TEXT NOT NULL DEFAULT '',
  template TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'logged', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agency_id INTEGER NOT NULL, user_id INTEGER,
  action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '', entity_id INTEGER,
  detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`];

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  const row = db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get() as { v: number };
  MIGRATIONS.forEach((sql, i) => {
    const version = i + 1;
    if (version > row.v) {
      db.exec('BEGIN');
      try { db.exec(sql); db.prepare('INSERT INTO schema_migrations(version) VALUES (?)').run(version); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  });
  return db;
}
