import { PoolClient } from 'pg';
import pool from '../../database/connection';

type Queryable = Pick<PoolClient, 'query'>;

export const SETTING_KEYS = {
  TDS_PERCENTAGE: 'tds_percentage',
} as const;

export interface TdsSettingRecord {
  tdsPercentage: number;
  updatedAt: Date | null;
  updatedBy: string | null;
  updatedByName: string | null;
}

export interface TdsBreakdown {
  grossAmount: number;
  tdsPercentage: number;
  tdsAmount: number;
  netAmount: number;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Calculates exact TDS breakdown guaranteeing tdsAmount + netAmount === grossAmount.
 */
export function calculateTdsBreakdown(
  grossAmount: number,
  tdsPercentage: number
): TdsBreakdown {
  const gross = round2(grossAmount);
  const rate = Math.min(99.99, Math.max(0, round2(tdsPercentage)));
  const tdsAmount = round2((gross * rate) / 100);
  const netAmount = round2(gross - tdsAmount);
  return {
    grossAmount: gross,
    tdsPercentage: rate,
    tdsAmount,
    netAmount,
  };
}

export const settingsRepository = {
  getTdsPercentage: async (client?: Queryable): Promise<number> => {
    const db = client ?? pool;
    const result = await db.query<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = $1`,
      [SETTING_KEYS.TDS_PERCENTAGE]
    );
    const parsed = Number(result.rows[0]?.value ?? 0);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 99.99) {
      return 0;
    }
    return round2(parsed);
  },

  getTdsSetting: async (): Promise<TdsSettingRecord> => {
    const result = await pool.query<{
      value: string;
      updated_at: Date;
      updated_by: string | null;
      updated_by_name: string | null;
    }>(
      `SELECT s.value, s.updated_at, s.updated_by, u.name AS updated_by_name
       FROM app_settings s
       LEFT JOIN users u ON u.id = s.updated_by
       WHERE s.key = $1`,
      [SETTING_KEYS.TDS_PERCENTAGE]
    );
    const row = result.rows[0];
    if (!row) {
      return {
        tdsPercentage: 0,
        updatedAt: null,
        updatedBy: null,
        updatedByName: null,
      };
    }
    const parsed = Number(row.value);
    return {
      tdsPercentage: Number.isFinite(parsed) ? round2(parsed) : 0,
      updatedAt: row.updated_at,
      updatedBy: row.updated_by,
      updatedByName: row.updated_by_name,
    };
  },

  upsertTdsPercentage: async (
    tdsPercentage: number,
    adminId: string
  ): Promise<TdsSettingRecord> => {
    const normalized = round2(tdsPercentage);
    await pool.query(
      `INSERT INTO app_settings (key, value, description, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (key) DO UPDATE SET
         value = EXCLUDED.value,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
      [
        SETTING_KEYS.TDS_PERCENTAGE,
        normalized.toFixed(2),
        'TDS deduction percentage (0-99.99) applied to partner withdrawals',
        adminId,
      ]
    );
    return settingsRepository.getTdsSetting();
  },
};
