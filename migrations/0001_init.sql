-- NOVA Ledger Cloudflare D1 初始化表结构 (SQLite)
-- 远端建表执行:
--   npx wrangler d1 execute nova-ledger --remote --file=migrations/0001_init.sql

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category TEXT NOT NULL,
  note TEXT,
  occurred_at TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tx_occurred
  ON transactions (occurred_at DESC, created_at DESC);
