import pool from '../../database/connection';
import { ResolvedDateRange } from './reports.date-range';
import {
  PartnerReportDataset,
  PartnerReportExportRow,
  PartnerReportFilterOptions,
  PartnerReportFilters,
  PartnerReportKpis,
} from './partners-report.types';

interface KpiRow {
  total_users: string;
  total_garage_owners: string;
  total_workers: string;
  total_pending_users: string;
  total_blocked_users: string;
  total_rejected_users: string;
  total_dealers: string;
}

interface ExportDbRow {
  id: string;
  name: string | null;
  mobile_number: string | null;
  email: string | null;
  user_type: string | null;
  date_of_birth: Date | string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  avatar_url: string | null;
  garage_id: string | null;
  garage_role: string | null;
  garage_name: string | null;
  garage_owner_name: string | null;
  garage_owner_mobile: string | null;
  workers_count: string | number | null;
  approval_status: string;
  is_verified: boolean;
  is_active: boolean;
  is_blocked: boolean;
  profile_completed: boolean;
  deletion_request_status: string | null;
  wallet_balance: string | number;
  reward_points: string | number;
  total_qr_scans: string | number;
  total_qr_cash_earned: string | number;
  total_qr_points_earned: string | number;
  last_scan_at: Date | null;
  total_withdrawn: string | number;
  pending_withdrawal_amount: string | number;
  total_withdrawal_requests: string | number;
  successful_withdrawals: string | number;
  failed_withdrawals: string | number;
  last_withdrawal_at: Date | null;
  payout_method: string | null;
  payout_account_holder: string | null;
  payout_bank_name: string | null;
  payout_account_number: string | null;
  payout_ifsc_code: string | null;
  payout_upi_id: string | null;
  total_gift_requests: string | number;
  pending_gifts: string | number;
  gifted_count: string | number;
  rejected_gifts: string | number;
  total_points_spent_on_gifts: string | number;
  aadhaar_status: string | null;
  aadhaar_number: string | null;
  aadhaar_front_url: string | null;
  aadhaar_back_url: string | null;
  pan_status: string | null;
  pan_number: string | null;
  pan_front_url: string | null;
  pan_back_url: string | null;
  created_at: Date;
  updated_at: Date;
}

function buildBaseConditions(
  filters: PartnerReportFilters,
  dateRange: ResolvedDateRange
): { conditions: string[]; values: unknown[]; nextIndex: number } {
  const conditions: string[] = [`u.role = 'user'`, `u.deleted_at IS NULL`];
  const values: unknown[] = [];
  let idx = 1;

  if (filters.city?.trim()) {
    conditions.push(`LOWER(TRIM(u.city)) = LOWER(TRIM($${idx++}))`);
    values.push(filters.city.trim());
  }

  if (filters.pincode?.trim()) {
    conditions.push(`u.pincode = $${idx++}`);
    values.push(filters.pincode.trim());
  }

  if (dateRange.startDate) {
    conditions.push(`u.created_at >= $${idx++}::timestamp`);
    values.push(dateRange.startDate.toISOString());
  }

  if (dateRange.endDate) {
    conditions.push(`u.created_at <= $${idx++}::timestamp`);
    values.push(dateRange.endDate.toISOString());
  }

  return { conditions, values, nextIndex: idx };
}

function datasetCondition(dataset: PartnerReportDataset): string {
  switch (dataset) {
    case 'users':
      return `u.approval_status = 'approved' AND u.is_verified = true AND u.is_blocked = false`;
    case 'garage_owners':
      return `u.approval_status = 'approved' AND u.is_verified = true AND u.is_blocked = false AND u.garage_role = 'owner'`;
    case 'workers':
      return `u.approval_status = 'approved' AND u.is_verified = true AND u.is_blocked = false AND u.garage_role = 'worker'`;
    case 'pending_users':
      return `u.approval_status = 'pending' AND u.is_blocked = false`;
    case 'blocked_users':
      return `u.is_blocked = true`;
  }
}

function mapExportRow(row: ExportDbRow): PartnerReportExportRow {
  return {
    id: row.id,
    name: row.name,
    mobileNumber: row.mobile_number,
    email: row.email,
    userType: row.user_type,
    dateOfBirth: row.date_of_birth,
    city: row.city,
    state: row.state,
    pincode: row.pincode,
    avatarUrl: row.avatar_url,
    garageId: row.garage_id,
    garageRole: row.garage_role,
    garageName: row.garage_name,
    garageOwnerName: row.garage_owner_name,
    garageOwnerMobile: row.garage_owner_mobile,
    workersCount: Number(row.workers_count ?? 0),
    approvalStatus: row.approval_status,
    isVerified: Boolean(row.is_verified),
    isActive: Boolean(row.is_active),
    isBlocked: Boolean(row.is_blocked),
    profileCompleted: Boolean(row.profile_completed),
    deletionRequestStatus: row.deletion_request_status,
    walletBalance: Number(row.wallet_balance ?? 0),
    rewardPoints: Number(row.reward_points ?? 0),
    totalQrScans: Number(row.total_qr_scans ?? 0),
    totalQrCashEarned: Number(row.total_qr_cash_earned ?? 0),
    totalQrPointsEarned: Number(row.total_qr_points_earned ?? 0),
    lastScanAt: row.last_scan_at,
    totalWithdrawn: Number(row.total_withdrawn ?? 0),
    pendingWithdrawalAmount: Number(row.pending_withdrawal_amount ?? 0),
    totalWithdrawalRequests: Number(row.total_withdrawal_requests ?? 0),
    successfulWithdrawals: Number(row.successful_withdrawals ?? 0),
    failedWithdrawals: Number(row.failed_withdrawals ?? 0),
    lastWithdrawalAt: row.last_withdrawal_at,
    payoutMethod: row.payout_method,
    payoutAccountHolder: row.payout_account_holder,
    payoutBankName: row.payout_bank_name,
    payoutAccountNumber: row.payout_account_number,
    payoutIfscCode: row.payout_ifsc_code,
    payoutUpiId: row.payout_upi_id,
    totalGiftRequests: Number(row.total_gift_requests ?? 0),
    pendingGifts: Number(row.pending_gifts ?? 0),
    giftedCount: Number(row.gifted_count ?? 0),
    rejectedGifts: Number(row.rejected_gifts ?? 0),
    totalPointsSpentOnGifts: Number(row.total_points_spent_on_gifts ?? 0),
    aadhaarStatus: row.aadhaar_status,
    aadhaarNumber: row.aadhaar_number,
    aadhaarFrontUrl: row.aadhaar_front_url,
    aadhaarBackUrl: row.aadhaar_back_url,
    panStatus: row.pan_status,
    panNumber: row.pan_number,
    panFrontUrl: row.pan_front_url,
    panBackUrl: row.pan_back_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const partnersReportRepository = {
  getKpis: async (
    filters: PartnerReportFilters,
    dateRange: ResolvedDateRange
  ): Promise<PartnerReportKpis> => {
    const { conditions, values } = buildBaseConditions(filters, dateRange);
    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const result = await pool.query<KpiRow>(
      `SELECT
         COUNT(*) FILTER (
           WHERE u.approval_status = 'approved' AND u.is_verified = true AND u.is_blocked = false
         )::text AS total_users,
         COUNT(*) FILTER (
           WHERE u.approval_status = 'approved' AND u.is_verified = true AND u.is_blocked = false AND u.garage_role = 'owner'
         )::text AS total_garage_owners,
         COUNT(*) FILTER (
           WHERE u.approval_status = 'approved' AND u.is_verified = true AND u.is_blocked = false AND u.garage_role = 'worker'
         )::text AS total_workers,
         COUNT(*) FILTER (
           WHERE u.approval_status = 'pending' AND u.is_blocked = false
         )::text AS total_pending_users,
         COUNT(*) FILTER (
           WHERE u.is_blocked = true
         )::text AS total_blocked_users,
         COUNT(*) FILTER (
           WHERE u.approval_status = 'rejected' AND u.is_blocked = false
         )::text AS total_rejected_users,
         COUNT(*) FILTER (
           WHERE u.approval_status = 'approved' AND u.is_verified = true AND u.is_blocked = false AND u.user_type = 'dealer'
         )::text AS total_dealers
       FROM users u
       ${whereClause}`,
      values
    );

    const row = result.rows[0];
    return {
      totalUsers: Number(row?.total_users ?? 0),
      totalGarageOwners: Number(row?.total_garage_owners ?? 0),
      totalWorkers: Number(row?.total_workers ?? 0),
      totalPendingUsers: Number(row?.total_pending_users ?? 0),
      totalBlockedUsers: Number(row?.total_blocked_users ?? 0),
      totalRejectedUsers: Number(row?.total_rejected_users ?? 0),
      totalDealers: Number(row?.total_dealers ?? 0),
    };
  },

  getFilterOptions: async (city?: string): Promise<PartnerReportFilterOptions> => {
    const cityPromise = pool.query<{ city: string }>(
      `SELECT DISTINCT TRIM(city) AS city
       FROM users
       WHERE role = 'user'
         AND deleted_at IS NULL
         AND city IS NOT NULL
         AND TRIM(city) <> ''
       ORDER BY city ASC`
    );

    const pincodeValues: unknown[] = [];
    let pincodeCityCondition = '';
    if (city?.trim()) {
      pincodeCityCondition = `AND LOWER(TRIM(city)) = LOWER(TRIM($1))`;
      pincodeValues.push(city.trim());
    }

    const pincodePromise = pool.query<{ pincode: string }>(
      `SELECT DISTINCT TRIM(pincode) AS pincode
       FROM users
       WHERE role = 'user'
         AND deleted_at IS NULL
         AND pincode IS NOT NULL
         AND TRIM(pincode) <> ''
         ${pincodeCityCondition}
       ORDER BY pincode ASC`,
      pincodeValues
    );

    const [citiesResult, pincodesResult] = await Promise.all([
      cityPromise,
      pincodePromise,
    ]);

    return {
      cities: citiesResult.rows.map((r) => r.city),
      pincodes: pincodesResult.rows.map((r) => r.pincode),
    };
  },

  getPartnerRowsByDataset: async (
    dataset: PartnerReportDataset,
    filters: PartnerReportFilters,
    dateRange: ResolvedDateRange
  ): Promise<PartnerReportExportRow[]> => {
    const { conditions, values } = buildBaseConditions(filters, dateRange);
    conditions.push(`(${datasetCondition(dataset)})`);
    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const result = await pool.query<ExportDbRow>(
      `SELECT
         u.id,
         u.name,
         u.mobile_number,
         u.email,
         u.user_type,
         u.date_of_birth,
         u.city,
         u.state,
         u.pincode,
         u.avatar_url,
         u.garage_id,
         u.garage_role,
         COALESCE(g.name, u.garage_name) AS garage_name,
         COALESCE(owner_u.name, u.garage_owner_name) AS garage_owner_name,
         owner_u.mobile_number AS garage_owner_mobile,
         COALESCE(workers.workers_count, 0) AS workers_count,
         u.approval_status,
         u.is_verified,
         u.is_active,
         u.is_blocked,
         u.profile_completed,
         del.status AS deletion_request_status,
         u.wallet_balance,
         u.reward_points,
         COALESCE(scans.total_qr_scans, 0) AS total_qr_scans,
         COALESCE(scans.total_qr_cash_earned, 0) AS total_qr_cash_earned,
         COALESCE(scans.total_qr_points_earned, 0) AS total_qr_points_earned,
         scans.last_scan_at,
         COALESCE(wd.total_withdrawn, 0) AS total_withdrawn,
         COALESCE(wd.pending_withdrawal_amount, 0) AS pending_withdrawal_amount,
         COALESCE(wd.total_withdrawal_requests, 0) AS total_withdrawal_requests,
         COALESCE(wd.successful_withdrawals, 0) AS successful_withdrawals,
         COALESCE(wd.failed_withdrawals, 0) AS failed_withdrawals,
         wd.last_withdrawal_at,
         pp.account_type AS payout_method,
         pp.account_holder_name AS payout_account_holder,
         pp.bank_name AS payout_bank_name,
         pp.account_number AS payout_account_number,
         pp.ifsc_code AS payout_ifsc_code,
         pp.upi_id AS payout_upi_id,
         COALESCE(gifts.total_gift_requests, 0) AS total_gift_requests,
         COALESCE(gifts.pending_gifts, 0) AS pending_gifts,
         COALESCE(gifts.gifted_count, 0) AS gifted_count,
         COALESCE(gifts.rejected_gifts, 0) AS rejected_gifts,
         COALESCE(gifts.total_points_spent_on_gifts, 0) AS total_points_spent_on_gifts,
         aadhaar.status AS aadhaar_status,
         aadhaar.document_number AS aadhaar_number,
         aadhaar.document_front AS aadhaar_front_url,
         aadhaar.document_back AS aadhaar_back_url,
         pan.status AS pan_status,
         pan.document_number AS pan_number,
         pan.document_front AS pan_front_url,
         pan.document_back AS pan_back_url,
         u.created_at,
         u.updated_at
       FROM users u
       LEFT JOIN garages g ON g.id = u.garage_id
       LEFT JOIN users owner_u ON owner_u.id = g.owner_id AND owner_u.deleted_at IS NULL
       LEFT JOIN payout_profiles pp ON pp.user_id = u.id
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS workers_count
         FROM users w
         WHERE u.garage_role = 'owner'
           AND u.garage_id IS NOT NULL
           AND w.garage_id = u.garage_id
           AND w.garage_role = 'worker'
           AND w.deleted_at IS NULL
       ) workers ON true
       LEFT JOIN LATERAL (
         SELECT
           COUNT(*)::int AS total_qr_scans,
           COALESCE(SUM(rt.wallet_amount), 0) AS total_qr_cash_earned,
           COALESCE(SUM(rt.reward_points), 0)::int AS total_qr_points_earned,
           MAX(rt.redeemed_at) AS last_scan_at
         FROM redemption_transactions rt
         WHERE rt.user_id = u.id
       ) scans ON true
       LEFT JOIN LATERAL (
         SELECT
           COALESCE(SUM(w.amount) FILTER (WHERE w.status = 'success'), 0) AS total_withdrawn,
           COALESCE(SUM(w.amount) FILTER (WHERE w.status IN ('pending', 'processing')), 0) AS pending_withdrawal_amount,
           COUNT(*)::int AS total_withdrawal_requests,
           COUNT(*) FILTER (WHERE w.status = 'success')::int AS successful_withdrawals,
           COUNT(*) FILTER (WHERE w.status = 'failed')::int AS failed_withdrawals,
           MAX(w.requested_at) AS last_withdrawal_at
         FROM withdrawals w
         WHERE w.user_id = u.id
       ) wd ON true
       LEFT JOIN LATERAL (
         SELECT
           COUNT(*)::int AS total_gift_requests,
           COUNT(*) FILTER (WHERE rr.status = 'pending')::int AS pending_gifts,
           COUNT(*) FILTER (WHERE rr.status = 'gifted')::int AS gifted_count,
           COUNT(*) FILTER (WHERE rr.status = 'rejected')::int AS rejected_gifts,
           COALESCE(SUM(rr.points_spent) FILTER (WHERE rr.status <> 'rejected'), 0)::int AS total_points_spent_on_gifts
         FROM reward_redemptions rr
         WHERE rr.user_id = u.id
       ) gifts ON true
       LEFT JOIN LATERAL (
         SELECT ud.status, ud.document_number, ud.document_front, ud.document_back
         FROM user_documents ud
         WHERE ud.user_id = u.id AND ud.document_type = 'aadhaar'
         ORDER BY ud.created_at DESC
         LIMIT 1
       ) aadhaar ON true
       LEFT JOIN LATERAL (
         SELECT ud.status, ud.document_number, ud.document_front, ud.document_back
         FROM user_documents ud
         WHERE ud.user_id = u.id AND ud.document_type = 'pan'
         ORDER BY ud.created_at DESC
         LIMIT 1
       ) pan ON true
       LEFT JOIN LATERAL (
         SELECT adr.status
         FROM account_deletion_requests adr
         WHERE adr.user_id = u.id
         ORDER BY adr.requested_at DESC
         LIMIT 1
       ) del ON true
       ${whereClause}
       ORDER BY u.created_at DESC`,
      values
    );

    return result.rows.map(mapExportRow);
  },
};
