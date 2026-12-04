-- Migration 031: Snapshot payout destination details on withdrawals
-- Prevents historical withdrawal & wallet activity records from changing when a user
-- updates their payout_profiles row to a new UPI ID or bank account.

ALTER TABLE withdrawals
  ADD COLUMN IF NOT EXISTS account_type VARCHAR(20),
  ADD COLUMN IF NOT EXISTS account_holder_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS upi_id VARCHAR(255),
  ADD COLUMN IF NOT EXISTS bank_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS account_number VARCHAR(100),
  ADD COLUMN IF NOT EXISTS ifsc_code VARCHAR(20);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'withdrawals_account_type_check'
      AND conrelid = 'withdrawals'::regclass
  ) THEN
    ALTER TABLE withdrawals
      ADD CONSTRAINT withdrawals_account_type_check
      CHECK (account_type IS NULL OR account_type IN ('upi', 'bank'));
  END IF;
END $$;

-- Backfill existing rows from their linked payout_profiles row so future
-- profile updates do not mutate historical rows.
UPDATE withdrawals w
SET
  account_type = p.account_type,
  account_holder_name = p.account_holder_name,
  upi_id = p.upi_id,
  bank_name = p.bank_name,
  account_number = p.account_number,
  ifsc_code = p.ifsc_code
FROM payout_profiles p
WHERE p.id = w.payout_profile_id
  AND w.account_type IS NULL;
