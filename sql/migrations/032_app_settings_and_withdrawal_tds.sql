-- Migration 032: Global app_settings table (TDS %) and TDS snapshot columns on withdrawals
-- Idempotent (safe to re-run)

CREATE TABLE IF NOT EXISTS app_settings (
  key VARCHAR(100) PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT,
  updated_by UUID REFERENCES users (id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO app_settings (key, value, description)
VALUES (
  'tds_percentage',
  '0',
  'TDS deduction percentage (0-99.99) applied to partner withdrawals'
)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE withdrawals
  ADD COLUMN IF NOT EXISTS tds_percentage NUMERIC(5, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tds_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;

-- Backfill existing historical withdrawal rows (0% TDS applied previously)
UPDATE withdrawals
SET
  tds_percentage = 0,
  tds_amount = 0,
  net_amount = amount
WHERE net_amount = 0
  AND tds_amount = 0
  AND amount > 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'withdrawals_tds_percentage_check'
      AND conrelid = 'withdrawals'::regclass
  ) THEN
    ALTER TABLE withdrawals
      ADD CONSTRAINT withdrawals_tds_percentage_check
      CHECK (tds_percentage >= 0 AND tds_percentage <= 99.99);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'withdrawals_tds_amount_check'
      AND conrelid = 'withdrawals'::regclass
  ) THEN
    ALTER TABLE withdrawals
      ADD CONSTRAINT withdrawals_tds_amount_check
      CHECK (tds_amount >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'withdrawals_net_amount_check'
      AND conrelid = 'withdrawals'::regclass
  ) THEN
    ALTER TABLE withdrawals
      ADD CONSTRAINT withdrawals_net_amount_check
      CHECK (net_amount >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'withdrawals_tds_balance_check'
      AND conrelid = 'withdrawals'::regclass
  ) THEN
    ALTER TABLE withdrawals
      ADD CONSTRAINT withdrawals_tds_balance_check
      CHECK (tds_amount + net_amount = amount);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_withdrawals_status_processed
  ON withdrawals (status, processed_at DESC);
