import ExcelJS from 'exceljs';
import {
  maskAccountNumber,
  maskUpiId,
} from '../withdrawals/withdrawal.mask';
import {
  formatDateOnly,
  formatIstDate,
  formatIstDateTime,
  resolveReportDateRange,
} from './reports.date-range';
import {
  addDataSheet,
  addSummarySheet,
  createReportWorkbook,
  ExcelColumnDef,
} from './reports.excel';
import { partnersReportRepository } from './partners-report.repository';
import {
  PartnerReportDataset,
  PartnerReportExportQuery,
  PartnerReportExportRow,
  PartnerReportFilters,
} from './partners-report.types';

const DATASET_META: Record<
  PartnerReportDataset,
  { sheetName: string; label: string; headerColor: string }
> = {
  users: {
    sheetName: 'Total Users',
    label: 'Total Users (Verified & Active)',
    headerColor: '1A6B5C',
  },
  garage_owners: {
    sheetName: 'Garage Owners',
    label: 'Garage Owners (Verified & Active)',
    headerColor: '1D4ED8',
  },
  workers: {
    sheetName: 'Workers',
    label: 'Workers (Verified & Active)',
    headerColor: '0F766E',
  },
  pending_users: {
    sheetName: 'Pending Users',
    label: 'Pending Users (Unverified Requests)',
    headerColor: 'B45309',
  },
  blocked_users: {
    sheetName: 'Blocked Users',
    label: 'Blocked Users',
    headerColor: 'B91C1C',
  },
};

function formatUserType(type: string | null): string {
  if (!type) return 'N/A';
  if (type === 'dealer') return 'Dealer';
  if (type === 'mechanic') return 'Mechanic';
  return type;
}

function formatGarageRole(role: string | null): string {
  if (!role) return 'N/A';
  if (role === 'owner') return 'Garage Owner';
  if (role === 'worker') return 'Worker';
  return role;
}

function formatTitleCase(value: string | null | undefined): string {
  if (!value) return 'N/A';
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

const PARTNER_REPORT_COLUMNS: ExcelColumnDef<PartnerReportExportRow>[] = [
  { header: 'S.No', key: 'sno', width: 7, align: 'center', accessor: (_r, i) => i + 1 },
  { header: 'User ID', key: 'id', width: 38, accessor: (r) => r.id },
  { header: 'Partner Name', key: 'name', width: 24, accessor: (r) => r.name || 'N/A' },
  { header: 'Mobile Number', key: 'mobileNumber', width: 16, align: 'left', accessor: (r) => r.mobileNumber || 'N/A' },
  { header: 'Email', key: 'email', width: 28, accessor: (r) => r.email || 'N/A' },
  { header: 'User Type', key: 'userType', width: 14, accessor: (r) => formatUserType(r.userType) },
  { header: 'Date of Birth', key: 'dateOfBirth', width: 15, accessor: (r) => formatDateOnly(r.dateOfBirth) || 'N/A' },
  { header: 'City', key: 'city', width: 18, accessor: (r) => r.city || 'N/A' },
  { header: 'State', key: 'state', width: 18, accessor: (r) => r.state || 'N/A' },
  { header: 'Pincode', key: 'pincode', width: 12, align: 'left', accessor: (r) => r.pincode || 'N/A' },

  // Garage
  { header: 'Garage Role', key: 'garageRole', width: 16, accessor: (r) => formatGarageRole(r.garageRole) },
  { header: 'Garage ID', key: 'garageId', width: 38, accessor: (r) => r.garageId || 'N/A' },
  { header: 'Garage Name', key: 'garageName', width: 24, accessor: (r) => r.garageName || 'N/A' },
  { header: 'Garage Owner Name', key: 'garageOwnerName', width: 22, accessor: (r) => r.garageOwnerName || 'N/A' },
  { header: 'Garage Owner Mobile', key: 'garageOwnerMobile', width: 18, align: 'left', accessor: (r) => r.garageOwnerMobile || 'N/A' },
  { header: 'Workers Under Owner', key: 'workersCount', width: 14, numFmt: '#,##0', align: 'right', accessor: (r) => (r.garageRole === 'owner' ? r.workersCount : 0) },

  // Status
  { header: 'Approval Status', key: 'approvalStatus', width: 16, align: 'center', accessor: (r) => formatTitleCase(r.approvalStatus) },
  { header: 'Verified', key: 'isVerified', width: 11, align: 'center', accessor: (r) => r.isVerified },
  { header: 'Active', key: 'isActive', width: 10, align: 'center', accessor: (r) => r.isActive },
  { header: 'Blocked', key: 'isBlocked', width: 10, align: 'center', accessor: (r) => r.isBlocked },
  { header: 'Profile Completed', key: 'profileCompleted', width: 16, align: 'center', accessor: (r) => r.profileCompleted },
  { header: 'Deletion Request', key: 'deletionRequestStatus', width: 18, align: 'center', accessor: (r) => (r.deletionRequestStatus ? formatTitleCase(r.deletionRequestStatus) : 'None') },

  // Wallet & QR Scans
  { header: 'Wallet Balance (₹)', key: 'walletBalance', width: 18, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.walletBalance },
  { header: 'Reward Points Balance', key: 'rewardPoints', width: 18, numFmt: '#,##0', align: 'right', accessor: (r) => r.rewardPoints },
  { header: 'Total QR Scans', key: 'totalQrScans', width: 14, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalQrScans },
  { header: 'Total QR Cash Earned (₹)', key: 'totalQrCashEarned', width: 20, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.totalQrCashEarned },
  { header: 'Total QR Points Earned', key: 'totalQrPointsEarned', width: 18, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalQrPointsEarned },
  { header: 'Last QR Scan Date', key: 'lastScanAt', width: 22, accessor: (r) => formatIstDateTime(r.lastScanAt) || 'N/A' },

  // Withdrawals
  { header: 'Total Withdrawn (₹)', key: 'totalWithdrawn', width: 18, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.totalWithdrawn },
  { header: 'Pending Withdrawal (₹)', key: 'pendingWithdrawalAmount', width: 20, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.pendingWithdrawalAmount },
  { header: 'Total Withdrawal Requests', key: 'totalWithdrawalRequests', width: 18, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalWithdrawalRequests },
  { header: 'Successful Withdrawals', key: 'successfulWithdrawals', width: 16, numFmt: '#,##0', align: 'right', accessor: (r) => r.successfulWithdrawals },
  { header: 'Failed/Rejected Withdrawals', key: 'failedWithdrawals', width: 18, numFmt: '#,##0', align: 'right', accessor: (r) => r.failedWithdrawals },
  { header: 'Last Withdrawal Date', key: 'lastWithdrawalAt', width: 22, accessor: (r) => formatIstDateTime(r.lastWithdrawalAt) || 'N/A' },

  // Payout profile (sensitive account/UPI masked)
  { header: 'Payout Method', key: 'payoutMethod', width: 14, align: 'center', accessor: (r) => (r.payoutMethod ? r.payoutMethod.toUpperCase() : 'N/A') },
  { header: 'Payout Account Holder', key: 'payoutAccountHolder', width: 22, accessor: (r) => r.payoutAccountHolder || 'N/A' },
  { header: 'Bank Name', key: 'payoutBankName', width: 22, accessor: (r) => r.payoutBankName || 'N/A' },
  { header: 'Account Number (Masked)', key: 'payoutAccountNumber', width: 20, accessor: (r) => (r.payoutAccountNumber ? maskAccountNumber(r.payoutAccountNumber) : 'N/A') },
  { header: 'IFSC Code', key: 'payoutIfscCode', width: 15, accessor: (r) => r.payoutIfscCode || 'N/A' },
  { header: 'UPI ID (Masked)', key: 'payoutUpiId', width: 22, accessor: (r) => (r.payoutUpiId ? maskUpiId(r.payoutUpiId) : 'N/A') },

  // Reward Store / Gift Redemptions
  { header: 'Total Gift Requests', key: 'totalGiftRequests', width: 16, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalGiftRequests },
  { header: 'Pending Gifts', key: 'pendingGifts', width: 13, numFmt: '#,##0', align: 'right', accessor: (r) => r.pendingGifts },
  { header: 'Gifted Count', key: 'giftedCount', width: 13, numFmt: '#,##0', align: 'right', accessor: (r) => r.giftedCount },
  { header: 'Rejected Gifts', key: 'rejectedGifts', width: 13, numFmt: '#,##0', align: 'right', accessor: (r) => r.rejectedGifts },
  { header: 'Gift Points Spent', key: 'totalPointsSpentOnGifts', width: 16, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalPointsSpentOnGifts },

  // KYC Documents
  { header: 'Aadhaar Status', key: 'aadhaarStatus', width: 15, align: 'center', accessor: (r) => (r.aadhaarStatus ? formatTitleCase(r.aadhaarStatus) : 'Not Uploaded') },
  { header: 'Aadhaar Number', key: 'aadhaarNumber', width: 18, accessor: (r) => r.aadhaarNumber || 'N/A' },
  { header: 'Aadhaar Front URL', key: 'aadhaarFrontUrl', width: 32, accessor: (r) => r.aadhaarFrontUrl || 'N/A' },
  { header: 'Aadhaar Back URL', key: 'aadhaarBackUrl', width: 32, accessor: (r) => r.aadhaarBackUrl || 'N/A' },
  { header: 'PAN Status', key: 'panStatus', width: 15, align: 'center', accessor: (r) => (r.panStatus ? formatTitleCase(r.panStatus) : 'Not Uploaded') },
  { header: 'PAN Number', key: 'panNumber', width: 16, accessor: (r) => r.panNumber || 'N/A' },
  { header: 'PAN Front URL', key: 'panFrontUrl', width: 32, accessor: (r) => r.panFrontUrl || 'N/A' },
  { header: 'PAN Back URL', key: 'panBackUrl', width: 32, accessor: (r) => r.panBackUrl || 'N/A' },

  // Profile media & timestamps
  { header: 'Avatar URL', key: 'avatarUrl', width: 30, accessor: (r) => r.avatarUrl || 'N/A' },
  { header: 'Joined Date (IST)', key: 'createdAt', width: 22, accessor: (r) => formatIstDateTime(r.createdAt) },
  { header: 'Last Updated (IST)', key: 'updatedAt', width: 22, accessor: (r) => formatIstDateTime(r.updatedAt) },
];

export class PartnersReportService {
  async getKpis(filters: PartnerReportFilters) {
    const dateRange = resolveReportDateRange(
      filters.range ?? 'all',
      filters.startDate,
      filters.endDate
    );
    const kpis = await partnersReportRepository.getKpis(filters, dateRange);
    return {
      ...kpis,
      appliedFilters: {
        city: filters.city ?? null,
        pincode: filters.pincode ?? null,
        range: dateRange.preset,
        rangeLabel: dateRange.label,
        startDate: dateRange.startDateStr,
        endDate: dateRange.endDateStr,
      },
    };
  }

  async getFilterOptions(city?: string) {
    return partnersReportRepository.getFilterOptions(city);
  }

  async generateExportWorkbook(query: PartnerReportExportQuery): Promise<{
    workbook: ExcelJS.Workbook;
    filename: string;
  }> {
    const dateRange = resolveReportDateRange(
      query.range ?? 'all',
      query.startDate,
      query.endDate
    );

    const [kpis, ...datasetRows] = await Promise.all([
      partnersReportRepository.getKpis(query, dateRange),
      ...query.datasets.map((dataset) =>
        partnersReportRepository.getPartnerRowsByDataset(dataset, query, dateRange)
      ),
    ]);

    const workbook = createReportWorkbook('Partner Report');

    addSummarySheet(workbook, {
      sheetName: 'Summary',
      title: 'Accor Lubes — Partner Report',
      subtitle: `Generated on ${formatIstDateTime(new Date())} (IST)`,
      metadata: [
        { label: 'Date Range', value: dateRange.label },
        {
          label: 'Date Window (IST)',
          value:
            dateRange.startDateStr && dateRange.endDateStr
              ? `${dateRange.startDateStr} to ${dateRange.endDateStr}`
              : 'All Time',
        },
        { label: 'City Filter', value: query.city ?? 'All Cities' },
        { label: 'Pincode Filter', value: query.pincode ?? 'All Pincodes' },
        {
          label: 'Exported Sheets',
          value: query.datasets.map((d) => DATASET_META[d].sheetName).join(', '),
        },
      ],
      kpis: [
        {
          label: 'Total Users (Verified & Active)',
          value: kpis.totalUsers,
          description: 'Approved, verified, non-blocked, non-deleted users (includes dealers & mechanics)',
        },
        {
          label: 'Total Dealers (Verified & Active)',
          value: kpis.totalDealers,
          description: 'Breakdown of verified active users with user_type = dealer',
        },
        {
          label: 'Total Garage Owners (Verified & Active)',
          value: kpis.totalGarageOwners,
          description: 'Approved, verified, non-blocked mechanics with garage_role = owner',
        },
        {
          label: 'Total Workers (Verified & Active)',
          value: kpis.totalWorkers,
          description: 'Approved, verified, non-blocked mechanics with garage_role = worker',
        },
        {
          label: 'Total Pending Users',
          value: kpis.totalPendingUsers,
          description: 'Users waiting for admin approval / verification (not blocked)',
        },
        {
          label: 'Total Blocked Users',
          value: kpis.totalBlockedUsers,
          description: 'Non-deleted user accounts currently blocked by admin',
        },
        {
          label: 'Total Rejected Users',
          value: kpis.totalRejectedUsers,
          description: 'Users whose approval request was rejected (not blocked)',
        },
      ],
      notes: [
        'All soft-deleted users are excluded from KPI counts and exported sheets.',
        'Total Garage Owners and Total Workers count only verified, approved, non-blocked accounts.',
        'Bank account numbers and UPI IDs are masked for security in exported spreadsheets.',
        'All dates and timestamps are formatted in Indian Standard Time (IST).',
      ],
    });

    query.datasets.forEach((dataset, index) => {
      const meta = DATASET_META[dataset];
      addDataSheet(workbook, {
        sheetName: meta.sheetName,
        columns: PARTNER_REPORT_COLUMNS,
        rows: datasetRows[index],
        headerColor: meta.headerColor,
        emptyMessage: `No ${meta.label.toLowerCase()} found matching the selected filters.`,
      });
    });

    const todayStr = formatIstDate(new Date());
    const citySlug = query.city ? `-${query.city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : '';
    const pinSlug = query.pincode ? `-${query.pincode}` : '';
    const filename = `partner-report-${dateRange.preset}${citySlug}${pinSlug}-${todayStr}.xlsx`;

    return { workbook, filename };
  }
}

export const partnersReportService = new PartnersReportService();
