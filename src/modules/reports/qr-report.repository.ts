import pool from '../../database/connection';
import { ResolvedDateRange } from './reports.date-range';
import { QrReportFilters, QrReportKpis } from './qr-report.types';

interface QrKpiRow {
  total_generated: string;
  total_unused: string;
  total_expired: string;
}

interface ScanKpiRow {
  total_scanned: string;
  total_cash_credited: string;
  total_points_credited: string;
}

interface RedeemedWithdrawalRow {
  total_redeemed: string;
  total_redeemed_amount: string;
}

interface BatchKpiRow {
  total_batches: string;
  active_batches: string;
  expired_batches: string;
}

function buildBatchStatusCondition(
  status: QrReportFilters['status'],
  alias: string,
  values: unknown[],
  startIndex: number
): { condition: string | null; nextIndex: number } {
  if (!status) return { condition: null, nextIndex: startIndex };
  if (status === 'active') return { condition: `${alias}.active = true`, nextIndex: startIndex };
  if (status === 'inactive') return { condition: `${alias}.active = false`, nextIndex: startIndex };
  values.push(status);
  return {
    condition: `${alias}.status = $${startIndex}`,
    nextIndex: startIndex + 1,
  };
}

function appendDateConditions(
  columnSql: string,
  dateRange: ResolvedDateRange,
  conditions: string[],
  values: unknown[],
  startIndex: number
): number {
  let idx = startIndex;
  if (dateRange.startDate) {
    conditions.push(`${columnSql} >= $${idx++}::timestamp`);
    values.push(dateRange.startDate.toISOString());
  }
  if (dateRange.endDate) {
    conditions.push(`${columnSql} <= $${idx++}::timestamp`);
    values.push(dateRange.endDate.toISOString());
  }
  return idx;
}

export const qrReportRepository = {
  /**
   * Business definitions:
   * - Generated: QR codes created in `qr_codes` (filtered by created_at in range).
   * - Scanned: QR codes scanned & amount credited to user wallet (`redemption_transactions`).
   * - Redeemed: Successful bank withdrawals (`withdrawals` where status = 'success').
   * - Unused: Unredeemed QR codes whose batch is not expired (end_date IS NULL OR >= CURRENT_DATE).
   * - Expired: Unredeemed QR codes whose batch end_date < CURRENT_DATE.
   */
  getKpis: async (
    filters: QrReportFilters,
    dateRange: ResolvedDateRange
  ): Promise<QrReportKpis> => {
    // 1. QR codes generated / unused / expired
    const qrConditions: string[] = [];
    const qrValues: unknown[] = [];
    let qrIdx = 1;
    qrIdx = appendDateConditions('qc.created_at', dateRange, qrConditions, qrValues, qrIdx);
    if (filters.productId) {
      qrConditions.push(`qc.product_id = $${qrIdx++}`);
      qrValues.push(filters.productId);
    }
    const qrStatus = buildBatchStatusCondition(filters.status, 'qb', qrValues, qrIdx);
    if (qrStatus.condition) {
      qrConditions.push(qrStatus.condition);
    }
    const qrWhere = qrConditions.length > 0 ? `WHERE ${qrConditions.join(' AND ')}` : '';

    // 2. Scanned QRs (wallet credited via redemption_transactions)
    const scanConditions: string[] = [];
    const scanValues: unknown[] = [];
    let scanIdx = 1;
    scanIdx = appendDateConditions('rt.redeemed_at', dateRange, scanConditions, scanValues, scanIdx);
    if (filters.productId) {
      scanConditions.push(`rt.product_id = $${scanIdx++}`);
      scanValues.push(filters.productId);
    }
    const scanStatus = buildBatchStatusCondition(filters.status, 'qb', scanValues, scanIdx);
    if (scanStatus.condition) {
      scanConditions.push(scanStatus.condition);
    }
    const scanWhere = scanConditions.length > 0 ? `WHERE ${scanConditions.join(' AND ')}` : '';

    // 3. Redeemed = successful bank withdrawals (user-wallet level, filtered by date range)
    const wdConditions: string[] = [`w.status = 'success'`];
    const wdValues: unknown[] = [];
    appendDateConditions(
      'COALESCE(w.processed_at, w.requested_at)',
      dateRange,
      wdConditions,
      wdValues,
      1
    );
    const wdWhere = `WHERE ${wdConditions.join(' AND ')}`;

    // 4. Batch counts
    const batchConditions: string[] = [];
    const batchValues: unknown[] = [];
    let batchIdx = 1;
    batchIdx = appendDateConditions('qb.created_at', dateRange, batchConditions, batchValues, batchIdx);
    if (filters.productId) {
      batchConditions.push(`qb.product_id = $${batchIdx++}`);
      batchValues.push(filters.productId);
    }
    const batchStatus = buildBatchStatusCondition(filters.status, 'qb', batchValues, batchIdx);
    if (batchStatus.condition) {
      batchConditions.push(batchStatus.condition);
    }
    const batchWhere = batchConditions.length > 0 ? `WHERE ${batchConditions.join(' AND ')}` : '';

    const [qrRes, scanRes, wdRes, batchRes] = await Promise.all([
      pool.query<QrKpiRow>(
        `SELECT
           COUNT(qc.id)::text AS total_generated,
           COUNT(qc.id) FILTER (
             WHERE qc.redeemed = false
               AND (qb.end_date IS NULL OR qb.end_date >= CURRENT_DATE)
           )::text AS total_unused,
           COUNT(qc.id) FILTER (
             WHERE qc.redeemed = false
               AND qb.end_date IS NOT NULL
               AND qb.end_date < CURRENT_DATE
           )::text AS total_expired
         FROM qr_codes qc
         LEFT JOIN qr_batches qb ON qb.id = qc.batch_id
         ${qrWhere}`,
        qrValues
      ),
      pool.query<ScanKpiRow>(
        `SELECT
           COUNT(rt.id)::text AS total_scanned,
           COALESCE(SUM(rt.wallet_amount), 0)::text AS total_cash_credited,
           COALESCE(SUM(rt.reward_points), 0)::text AS total_points_credited
         FROM redemption_transactions rt
         LEFT JOIN qr_batches qb ON qb.id = rt.batch_id
         ${scanWhere}`,
        scanValues
      ),
      pool.query<RedeemedWithdrawalRow>(
        `SELECT
           COUNT(w.id)::text AS total_redeemed,
           COALESCE(SUM(w.amount), 0)::text AS total_redeemed_amount
         FROM withdrawals w
         ${wdWhere}`,
        wdValues
      ),
      pool.query<BatchKpiRow>(
        `SELECT
           COUNT(qb.id)::text AS total_batches,
           COUNT(qb.id) FILTER (WHERE qb.active = true)::text AS active_batches,
           COUNT(qb.id) FILTER (
             WHERE qb.end_date IS NOT NULL AND qb.end_date < CURRENT_DATE
           )::text AS expired_batches
         FROM qr_batches qb
         ${batchWhere}`,
        batchValues
      ),
    ]);

    const qrRow = qrRes.rows[0];
    const scanRow = scanRes.rows[0];
    const wdRow = wdRes.rows[0];
    const batchRow = batchRes.rows[0];

    return {
      totalGenerated: Number(qrRow?.total_generated ?? 0),
      totalScanned: Number(scanRow?.total_scanned ?? 0),
      totalRedeemed: Number(wdRow?.total_redeemed ?? 0),
      totalRedeemedAmount: Number(wdRow?.total_redeemed_amount ?? 0),
      totalUnused: Number(qrRow?.total_unused ?? 0),
      totalExpired: Number(qrRow?.total_expired ?? 0),
      totalCashCredited: Number(scanRow?.total_cash_credited ?? 0),
      totalPointsCredited: Number(scanRow?.total_points_credited ?? 0),
      totalBatches: Number(batchRow?.total_batches ?? 0),
      activeBatches: Number(batchRow?.active_batches ?? 0),
      expiredBatches: Number(batchRow?.expired_batches ?? 0),
    };
  },
};
