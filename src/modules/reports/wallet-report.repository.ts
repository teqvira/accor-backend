import pool from '../../database/connection';
import { ResolvedDateRange } from './reports.date-range';
import {
  UserWalletBalanceExportRow,
  WalletCreditExportRow,
  WalletReportFilters,
  WithdrawalExportRow,
} from './wallet-report.types';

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

export interface WalletDbAggregates {
  totalUserWalletBalance: number;
  totalWalletUsersCount: number;
  totalCreditsAmount: number;
  totalCreditsCount: number;
  totalRewardsDistributed: number;
  totalWithdrawalsCount: number;
  totalRedeemedCount: number;
  totalRedeemedGrossAmount: number;
  totalRedeemedNetAmount: number;
  totalTdsDeducted: number;
  pendingWithdrawalsCount: number;
  pendingWithdrawalsAmount: number;
  pendingTdsAmount: number;
  failedWithdrawalsCount: number;
  failedWithdrawalsAmount: number;
}

export const walletReportRepository = {
  getAggregates: async (
    dateRange: ResolvedDateRange
  ): Promise<WalletDbAggregates> => {
    const creditConditions: string[] = [`wt.type = 'credit'`];
    const creditValues: unknown[] = [];
    appendDateConditions(
      'wt.created_at',
      dateRange,
      creditConditions,
      creditValues,
      1
    );

    const wdConditions: string[] = [];
    const wdValues: unknown[] = [];
    appendDateConditions(
      'COALESCE(w.processed_at, w.requested_at)',
      dateRange,
      wdConditions,
      wdValues,
      1
    );
    const wdWhere =
      wdConditions.length > 0 ? `WHERE ${wdConditions.join(' AND ')}` : '';

    const [usersRes, creditsRes, wdRes] = await Promise.all([
      pool.query<{
        total_wallet_balance: string;
        total_users: string;
      }>(
        `SELECT
           COALESCE(SUM(wallet_balance), 0)::text AS total_wallet_balance,
           COUNT(*)::text AS total_users
         FROM users
         WHERE role = 'user' AND deleted_at IS NULL`
      ),
      pool.query<{
        total_credits: string;
        credits_count: string;
        total_rewards_distributed: string;
      }>(
        `SELECT
           COALESCE(SUM(wt.amount), 0)::text AS total_credits,
           COUNT(*)::text AS credits_count,
           COALESCE(SUM(wt.amount) FILTER (WHERE wt.reference_type = 'qr_redemption'), 0)::text AS total_rewards_distributed
         FROM wallet_transactions wt
         WHERE ${creditConditions.join(' AND ')}`,
        creditValues
      ),
      pool.query<{
        total_count: string;
        success_count: string;
        success_gross: string;
        success_net: string;
        success_tds: string;
        pending_count: string;
        pending_amount: string;
        pending_tds: string;
        failed_count: string;
        failed_amount: string;
      }>(
        `SELECT
           COUNT(*)::text AS total_count,
           COUNT(*) FILTER (WHERE w.status = 'success')::text AS success_count,
           COALESCE(SUM(w.amount) FILTER (WHERE w.status = 'success'), 0)::text AS success_gross,
           COALESCE(SUM(w.net_amount) FILTER (WHERE w.status = 'success'), 0)::text AS success_net,
           COALESCE(SUM(w.tds_amount) FILTER (WHERE w.status = 'success'), 0)::text AS success_tds,
           COUNT(*) FILTER (WHERE w.status IN ('pending', 'processing'))::text AS pending_count,
           COALESCE(SUM(w.net_amount) FILTER (WHERE w.status IN ('pending', 'processing')), 0)::text AS pending_amount,
           COALESCE(SUM(w.tds_amount) FILTER (WHERE w.status IN ('pending', 'processing')), 0)::text AS pending_tds,
           COUNT(*) FILTER (WHERE w.status = 'failed')::text AS failed_count,
           COALESCE(SUM(w.amount) FILTER (WHERE w.status = 'failed'), 0)::text AS failed_amount
         FROM withdrawals w
         ${wdWhere}`,
        wdValues
      ),
    ]);

    const uRow = usersRes.rows[0];
    const cRow = creditsRes.rows[0];
    const wRow = wdRes.rows[0];

    return {
      totalUserWalletBalance: Number(uRow?.total_wallet_balance ?? 0),
      totalWalletUsersCount: Number(uRow?.total_users ?? 0),
      totalCreditsAmount: Number(cRow?.total_credits ?? 0),
      totalCreditsCount: Number(cRow?.credits_count ?? 0),
      totalRewardsDistributed: Number(cRow?.total_rewards_distributed ?? 0),
      totalWithdrawalsCount: Number(wRow?.total_count ?? 0),
      totalRedeemedCount: Number(wRow?.success_count ?? 0),
      totalRedeemedGrossAmount: Number(wRow?.success_gross ?? 0),
      totalRedeemedNetAmount: Number(wRow?.success_net ?? 0),
      totalTdsDeducted: Number(wRow?.success_tds ?? 0),
      pendingWithdrawalsCount: Number(wRow?.pending_count ?? 0),
      pendingWithdrawalsAmount: Number(wRow?.pending_amount ?? 0),
      pendingTdsAmount: Number(wRow?.pending_tds ?? 0),
      failedWithdrawalsCount: Number(wRow?.failed_count ?? 0),
      failedWithdrawalsAmount: Number(wRow?.failed_amount ?? 0),
    };
  },

  getWalletCredits: async (
    dateRange: ResolvedDateRange
  ): Promise<WalletCreditExportRow[]> => {
    const conditions: string[] = [`wt.type = 'credit'`];
    const values: unknown[] = [];
    appendDateConditions('wt.created_at', dateRange, conditions, values, 1);

    const result = await pool.query<{
      id: string;
      user_id: string;
      user_name: string | null;
      mobile_number: string | null;
      user_type: string | null;
      city: string | null;
      pincode: string | null;
      amount: string | number;
      reference_type: string | null;
      reference_id: string | null;
      remarks: string | null;
      created_at: Date;
    }>(
      `SELECT
         wt.id,
         wt.user_id,
         u.name AS user_name,
         u.mobile_number,
         u.user_type,
         u.city,
         u.pincode,
         wt.amount,
         wt.reference_type,
         wt.reference_id,
         wt.remarks,
         wt.created_at
       FROM wallet_transactions wt
       LEFT JOIN users u ON u.id = wt.user_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY wt.created_at DESC`,
      values
    );

    return result.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      userName: r.user_name,
      mobileNumber: r.mobile_number,
      userType: r.user_type,
      city: r.city,
      pincode: r.pincode,
      amount: Number(r.amount),
      referenceType: r.reference_type,
      referenceId: r.reference_id,
      remarks: r.remarks,
      createdAt: r.created_at,
    }));
  },

  getUserWalletBalances: async (
    dateRange: ResolvedDateRange
  ): Promise<UserWalletBalanceExportRow[]> => {
    const values: unknown[] = [];
    let idx = 1;

    const creditConds: string[] = [`wt.type = 'credit'`];
    idx = appendDateConditions('wt.created_at', dateRange, creditConds, values, idx);

    const scanConds: string[] = [];
    idx = appendDateConditions('rt.redeemed_at', dateRange, scanConds, values, idx);
    const scanWhere = scanConds.length > 0 ? `WHERE ${scanConds.join(' AND ')}` : '';

    const wdConds: string[] = [];
    idx = appendDateConditions(
      'COALESCE(w.processed_at, w.requested_at)',
      dateRange,
      wdConds,
      values,
      idx
    );
    const wdWhere = wdConds.length > 0 ? `WHERE ${wdConds.join(' AND ')}` : '';

    const result = await pool.query<{
      user_id: string;
      user_name: string | null;
      mobile_number: string | null;
      email: string | null;
      user_type: string | null;
      garage_role: string | null;
      city: string | null;
      state: string | null;
      pincode: string | null;
      approval_status: string;
      is_blocked: boolean;
      wallet_balance: string | number;
      reward_points: string | number;
      total_credited: string | number;
      total_qr_rewards: string | number;
      total_qr_scans: string | number;
      total_withdrawn_gross: string | number;
      total_tds_deducted: string | number;
      total_withdrawn_net: string | number;
      pending_withdrawal_amount: string | number;
      payout_method: string | null;
      last_activity_at: Date | null;
    }>(
      `WITH credit_agg AS (
         SELECT
           wt.user_id,
           COALESCE(SUM(wt.amount), 0) AS total_credited,
           COALESCE(SUM(wt.amount) FILTER (WHERE wt.reference_type = 'qr_redemption'), 0) AS total_qr_rewards,
           MAX(wt.created_at) AS last_credit_at
         FROM wallet_transactions wt
         WHERE ${creditConds.join(' AND ')}
         GROUP BY wt.user_id
       ),
       scan_agg AS (
         SELECT
           rt.user_id,
           COUNT(*)::int AS total_qr_scans,
           MAX(rt.redeemed_at) AS last_scan_at
         FROM redemption_transactions rt
         ${scanWhere}
         GROUP BY rt.user_id
       ),
       wd_agg AS (
         SELECT
           w.user_id,
           COALESCE(SUM(w.amount) FILTER (WHERE w.status = 'success'), 0) AS total_withdrawn_gross,
           COALESCE(SUM(w.tds_amount) FILTER (WHERE w.status = 'success'), 0) AS total_tds_deducted,
           COALESCE(SUM(w.net_amount) FILTER (WHERE w.status = 'success'), 0) AS total_withdrawn_net,
           COALESCE(SUM(w.net_amount) FILTER (WHERE w.status IN ('pending', 'processing')), 0) AS pending_withdrawal_amount,
           MAX(COALESCE(w.processed_at, w.requested_at)) AS last_wd_at
         FROM withdrawals w
         ${wdWhere}
         GROUP BY w.user_id
       )
       SELECT
         u.id AS user_id,
         u.name AS user_name,
         u.mobile_number,
         u.email,
         u.user_type,
         u.garage_role,
         u.city,
         u.state,
         u.pincode,
         u.approval_status,
         u.is_blocked,
         u.wallet_balance,
         u.reward_points,
         COALESCE(ca.total_credited, 0) AS total_credited,
         COALESCE(ca.total_qr_rewards, 0) AS total_qr_rewards,
         COALESCE(sa.total_qr_scans, 0) AS total_qr_scans,
         COALESCE(wa.total_withdrawn_gross, 0) AS total_withdrawn_gross,
         COALESCE(wa.total_tds_deducted, 0) AS total_tds_deducted,
         COALESCE(wa.total_withdrawn_net, 0) AS total_withdrawn_net,
         COALESCE(wa.pending_withdrawal_amount, 0) AS pending_withdrawal_amount,
         pp.account_type AS payout_method,
         GREATEST(ca.last_credit_at, sa.last_scan_at, wa.last_wd_at) AS last_activity_at
       FROM users u
       LEFT JOIN payout_profiles pp ON pp.user_id = u.id
       LEFT JOIN credit_agg ca ON ca.user_id = u.id
       LEFT JOIN scan_agg sa ON sa.user_id = u.id
       LEFT JOIN wd_agg wa ON wa.user_id = u.id
       WHERE u.role = 'user' AND u.deleted_at IS NULL
       ORDER BY u.wallet_balance DESC, u.created_at DESC`,
      values
    );

    return result.rows.map((r) => ({
      userId: r.user_id,
      userName: r.user_name,
      mobileNumber: r.mobile_number,
      email: r.email,
      userType: r.user_type,
      garageRole: r.garage_role,
      city: r.city,
      state: r.state,
      pincode: r.pincode,
      approvalStatus: r.approval_status,
      isBlocked: Boolean(r.is_blocked),
      walletBalance: Number(r.wallet_balance ?? 0),
      rewardPoints: Number(r.reward_points ?? 0),
      totalCredited: Number(r.total_credited ?? 0),
      totalQrRewards: Number(r.total_qr_rewards ?? 0),
      totalQrScans: Number(r.total_qr_scans ?? 0),
      totalWithdrawnGross: Number(r.total_withdrawn_gross ?? 0),
      totalTdsDeducted: Number(r.total_tds_deducted ?? 0),
      totalWithdrawnNet: Number(r.total_withdrawn_net ?? 0),
      pendingWithdrawalAmount: Number(r.pending_withdrawal_amount ?? 0),
      payoutMethod: r.payout_method,
      lastActivityAt: r.last_activity_at,
    }));
  },

  getWithdrawals: async (
    dateRange: ResolvedDateRange,
    filters: {
      scope: 'all' | 'pending' | 'success' | 'failed';
      status?: WalletReportFilters['status'];
    }
  ): Promise<WithdrawalExportRow[]> => {
    const conditions: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    idx = appendDateConditions(
      'COALESCE(w.processed_at, w.requested_at)',
      dateRange,
      conditions,
      values,
      idx
    );

    if (filters.scope === 'pending') {
      conditions.push(`w.status IN ('pending', 'processing')`);
    } else if (filters.scope === 'success') {
      conditions.push(`w.status = 'success'`);
    } else if (filters.scope === 'failed') {
      conditions.push(`w.status = 'failed'`);
    } else if (filters.status) {
      conditions.push(`w.status = $${idx++}`);
      values.push(filters.status);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query<{
      id: string;
      transaction_reference: string | null;
      provider: string | null;
      provider_payout_id: string | null;
      utr_number: string | null;
      user_id: string;
      user_name: string | null;
      mobile_number: string | null;
      user_type: string | null;
      city: string | null;
      pincode: string | null;
      account_type: string | null;
      account_holder_name: string | null;
      bank_name: string | null;
      account_number: string | null;
      ifsc_code: string | null;
      upi_id: string | null;
      gross_amount: string | number;
      tds_percentage: string | number;
      tds_amount: string | number;
      net_amount: string | number;
      status: string;
      remarks: string | null;
      admin_notes: string | null;
      reviewed_by_name: string | null;
      requested_at: Date;
      processed_at: Date | null;
    }>(
      `SELECT
         w.id,
         w.transaction_reference,
         w.provider,
         w.provider_payout_id,
         w.utr_number,
         w.user_id,
         u.name AS user_name,
         u.mobile_number,
         u.user_type,
         u.city,
         u.pincode,
         COALESCE(w.account_type, p.account_type) AS account_type,
         CASE WHEN w.account_type IS NOT NULL THEN w.account_holder_name ELSE p.account_holder_name END AS account_holder_name,
         CASE WHEN w.account_type IS NOT NULL THEN w.bank_name ELSE p.bank_name END AS bank_name,
         CASE WHEN w.account_type IS NOT NULL THEN w.account_number ELSE p.account_number END AS account_number,
         CASE WHEN w.account_type IS NOT NULL THEN w.ifsc_code ELSE p.ifsc_code END AS ifsc_code,
         CASE WHEN w.account_type IS NOT NULL THEN w.upi_id ELSE p.upi_id END AS upi_id,
         w.amount AS gross_amount,
         w.tds_percentage,
         w.tds_amount,
         w.net_amount,
         w.status,
         w.remarks,
         w.admin_notes,
         rev.name AS reviewed_by_name,
         w.requested_at,
         w.processed_at
       FROM withdrawals w
       LEFT JOIN payout_profiles p ON p.id = w.payout_profile_id
       LEFT JOIN users u ON u.id = w.user_id
       LEFT JOIN users rev ON rev.id = w.reviewed_by
       ${whereClause}
       ORDER BY w.requested_at DESC`,
      values
    );

    return result.rows.map((r) => ({
      id: r.id,
      transactionReference: r.transaction_reference,
      provider: r.provider,
      providerPayoutId: r.provider_payout_id,
      utrNumber: r.utr_number,
      userId: r.user_id,
      userName: r.user_name,
      mobileNumber: r.mobile_number,
      userType: r.user_type,
      city: r.city,
      pincode: r.pincode,
      accountType: r.account_type,
      accountHolderName: r.account_holder_name,
      bankName: r.bank_name,
      accountNumber: r.account_number,
      ifscCode: r.ifsc_code,
      upiId: r.upi_id,
      grossAmount: Number(r.gross_amount ?? 0),
      tdsPercentage: Number(r.tds_percentage ?? 0),
      tdsAmount: Number(r.tds_amount ?? 0),
      netAmount: Number(r.net_amount ?? 0),
      status: r.status,
      remarks: r.remarks,
      adminNotes: r.admin_notes,
      reviewedByName: r.reviewed_by_name,
      requestedAt: r.requested_at,
      processedAt: r.processed_at,
    }));
  },
};
