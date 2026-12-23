import ExcelJS from 'exceljs';
import { env } from '../../config/env';
import { settingsRepository } from '../settings/index';
import { cashfreePayoutService } from '../withdrawals/providers/cashfree-payout.provider';
import { razorpayPayoutService } from '../withdrawals/providers/razorpay-payout.provider';
import { PayoutProviderName } from '../withdrawals/withdrawal.constants';
import {
  maskAccountNumber,
  maskUpiId,
} from '../withdrawals/withdrawal.mask';
import {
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
import { walletReportRepository } from './wallet-report.repository';
import {
  UserWalletBalanceExportRow,
  WalletCreditExportRow,
  WalletReportDataset,
  WalletReportExportQuery,
  WalletReportFilters,
  WithdrawalExportRow,
} from './wallet-report.types';

const DATASET_META: Record<
  WalletReportDataset,
  { sheetName: string; label: string; headerColor: string }
> = {
  wallet_credits: {
    sheetName: 'Wallet Credits',
    label: 'Wallet Credits & Rewards',
    headerColor: '1A6B5C',
  },
  wallet_balances: {
    sheetName: 'Wallet Balances',
    label: 'User Wallet Balances',
    headerColor: '0F766E',
  },
  withdrawals_all: {
    sheetName: 'All Withdrawals',
    label: 'All Withdrawals',
    headerColor: '1D4ED8',
  },
  withdrawals_pending: {
    sheetName: 'Pending Withdrawals',
    label: 'Pending / Processing Withdrawals',
    headerColor: 'B45309',
  },
  withdrawals_success: {
    sheetName: 'Successful Withdrawals',
    label: 'Successful Withdrawals & TDS',
    headerColor: '15803D',
  },
  withdrawals_failed: {
    sheetName: 'Failed Withdrawals',
    label: 'Failed / Rejected Withdrawals',
    headerColor: 'B91C1C',
  },
};

function formatTitleCase(val: string | null | undefined): string {
  if (!val) return 'N/A';
  return val
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function formatWithdrawalStatus(status: string): string {
  if (status === 'failed') return 'Failed / Rejected';
  return formatTitleCase(status);
}

const WALLET_CREDIT_COLUMNS: ExcelColumnDef<WalletCreditExportRow>[] = [
  { header: 'S.No', key: 'sno', width: 7, align: 'center', accessor: (_r, i) => i + 1 },
  { header: 'Transaction ID', key: 'id', width: 38, accessor: (r) => r.id },
  { header: 'User Name', key: 'userName', width: 22, accessor: (r) => r.userName || 'N/A' },
  { header: 'Mobile Number', key: 'mobileNumber', width: 16, accessor: (r) => r.mobileNumber || 'N/A' },
  { header: 'User Type', key: 'userType', width: 14, accessor: (r) => formatTitleCase(r.userType) },
  { header: 'City', key: 'city', width: 16, accessor: (r) => r.city || 'N/A' },
  { header: 'Pincode', key: 'pincode', width: 12, accessor: (r) => r.pincode || 'N/A' },
  { header: 'Credit Amount (₹)', key: 'amount', width: 18, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.amount },
  { header: 'Reference Type', key: 'referenceType', width: 18, accessor: (r) => formatTitleCase(r.referenceType) },
  { header: 'Reference ID', key: 'referenceId', width: 38, accessor: (r) => r.referenceId || 'N/A' },
  { header: 'Remarks', key: 'remarks', width: 36, accessor: (r) => r.remarks || 'N/A' },
  { header: 'Credited Date (IST)', key: 'createdAt', width: 22, accessor: (r) => formatIstDateTime(r.createdAt) },
];

const WALLET_BALANCE_COLUMNS: ExcelColumnDef<UserWalletBalanceExportRow>[] = [
  { header: 'S.No', key: 'sno', width: 7, align: 'center', accessor: (_r, i) => i + 1 },
  { header: 'User ID', key: 'userId', width: 38, accessor: (r) => r.userId },
  { header: 'User Name', key: 'userName', width: 22, accessor: (r) => r.userName || 'N/A' },
  { header: 'Mobile Number', key: 'mobileNumber', width: 16, accessor: (r) => r.mobileNumber || 'N/A' },
  { header: 'Email', key: 'email', width: 26, accessor: (r) => r.email || 'N/A' },
  { header: 'User Type', key: 'userType', width: 14, accessor: (r) => formatTitleCase(r.userType) },
  { header: 'Garage Role', key: 'garageRole', width: 14, accessor: (r) => formatTitleCase(r.garageRole) },
  { header: 'City', key: 'city', width: 16, accessor: (r) => r.city || 'N/A' },
  { header: 'State', key: 'state', width: 16, accessor: (r) => r.state || 'N/A' },
  { header: 'Pincode', key: 'pincode', width: 12, accessor: (r) => r.pincode || 'N/A' },
  { header: 'Approval Status', key: 'approvalStatus', width: 16, align: 'center', accessor: (r) => formatTitleCase(r.approvalStatus) },
  { header: 'Blocked', key: 'isBlocked', width: 10, align: 'center', accessor: (r) => r.isBlocked },
  { header: 'Remaining Wallet Balance (₹)', key: 'walletBalance', width: 24, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.walletBalance },
  { header: 'Reward Points Balance', key: 'rewardPoints', width: 20, numFmt: '#,##0', align: 'right', accessor: (r) => r.rewardPoints },
  { header: 'Total Credited (₹)', key: 'totalCredited', width: 18, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.totalCredited },
  { header: 'Total QR Rewards (₹)', key: 'totalQrRewards', width: 20, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.totalQrRewards },
  { header: 'Total QR Scans', key: 'totalQrScans', width: 15, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalQrScans },
  { header: 'Gross Withdrawn (₹)', key: 'totalWithdrawnGross', width: 20, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.totalWithdrawnGross },
  { header: 'TDS Deducted (₹)', key: 'totalTdsDeducted', width: 18, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.totalTdsDeducted },
  { header: 'Net Paid Out (₹)', key: 'totalWithdrawnNet', width: 18, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.totalWithdrawnNet },
  { header: 'Pending Withdrawal (₹)', key: 'pendingWithdrawalAmount', width: 20, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.pendingWithdrawalAmount },
  { header: 'Payout Method', key: 'payoutMethod', width: 14, align: 'center', accessor: (r) => (r.payoutMethod ? r.payoutMethod.toUpperCase() : 'Not Set') },
  { header: 'Last Activity (IST)', key: 'lastActivityAt', width: 22, accessor: (r) => formatIstDateTime(r.lastActivityAt) || 'N/A' },
];

const WITHDRAWAL_COLUMNS: ExcelColumnDef<WithdrawalExportRow>[] = [
  { header: 'S.No', key: 'sno', width: 7, align: 'center', accessor: (_r, i) => i + 1 },
  { header: 'Withdrawal ID', key: 'id', width: 38, accessor: (r) => r.id },
  { header: 'Transaction Ref', key: 'transactionReference', width: 30, accessor: (r) => r.transactionReference || 'N/A' },
  { header: 'Provider', key: 'provider', width: 14, align: 'center', accessor: (r) => (r.provider ? r.provider.toUpperCase() : 'N/A') },
  { header: 'Provider Payout ID', key: 'providerPayoutId', width: 24, accessor: (r) => r.providerPayoutId || 'N/A' },
  { header: 'UTR Number', key: 'utrNumber', width: 24, accessor: (r) => r.utrNumber || 'N/A' },
  { header: 'User Name', key: 'userName', width: 22, accessor: (r) => r.userName || 'N/A' },
  { header: 'Mobile Number', key: 'mobileNumber', width: 16, accessor: (r) => r.mobileNumber || 'N/A' },
  { header: 'User Type', key: 'userType', width: 13, accessor: (r) => formatTitleCase(r.userType) },
  { header: 'City', key: 'city', width: 16, accessor: (r) => r.city || 'N/A' },
  { header: 'Pincode', key: 'pincode', width: 12, accessor: (r) => r.pincode || 'N/A' },
  { header: 'Payout Method', key: 'accountType', width: 14, align: 'center', accessor: (r) => (r.accountType ? r.accountType.toUpperCase() : 'N/A') },
  { header: 'Account Holder', key: 'accountHolderName', width: 22, accessor: (r) => r.accountHolderName || 'N/A' },
  { header: 'Bank Name', key: 'bankName', width: 22, accessor: (r) => r.bankName || 'N/A' },
  { header: 'Account Number (Masked)', key: 'accountNumber', width: 22, accessor: (r) => (r.accountNumber ? maskAccountNumber(r.accountNumber) : 'N/A') },
  { header: 'IFSC Code', key: 'ifscCode', width: 15, accessor: (r) => r.ifscCode || 'N/A' },
  { header: 'UPI ID (Masked)', key: 'upiId', width: 22, accessor: (r) => (r.upiId ? maskUpiId(r.upiId) : 'N/A') },
  { header: 'Gross Amount (₹)', key: 'grossAmount', width: 18, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.grossAmount },
  { header: 'TDS (%)', key: 'tdsPercentage', width: 11, numFmt: '0.00"%"', align: 'right', accessor: (r) => r.tdsPercentage },
  { header: 'TDS Amount (₹)', key: 'tdsAmount', width: 16, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.tdsAmount },
  { header: 'Net Paid Amount (₹)', key: 'netAmount', width: 19, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.netAmount },
  { header: 'Status', key: 'status', width: 18, align: 'center', accessor: (r) => formatWithdrawalStatus(r.status) },
  { header: 'Remarks / Failure Reason', key: 'remarks', width: 32, accessor: (r) => r.remarks || 'N/A' },
  { header: 'Admin Notes', key: 'adminNotes', width: 26, accessor: (r) => r.adminNotes || 'N/A' },
  { header: 'Reviewed By', key: 'reviewedByName', width: 20, accessor: (r) => r.reviewedByName || 'System' },
  { header: 'Requested Date (IST)', key: 'requestedAt', width: 22, accessor: (r) => formatIstDateTime(r.requestedAt) },
  { header: 'Processed Date (IST)', key: 'processedAt', width: 22, accessor: (r) => formatIstDateTime(r.processedAt) || 'N/A' },
];

async function getLivePayoutAccountBalance() {
  const activeProvider = env.PAYOUT_PROVIDER;
  const info =
    activeProvider === PayoutProviderName.CASHFREE
      ? await cashfreePayoutService.getAccountBalance()
      : await razorpayPayoutService.getAccountBalance();
  return { activeProvider, info };
}

export class WalletReportService {
  async getKpis(filters: WalletReportFilters) {
    const dateRange = resolveReportDateRange(
      filters.range ?? 'all',
      filters.startDate,
      filters.endDate
    );

    const [{ activeProvider, info }, agg, activeTdsPercentage] = await Promise.all([
      getLivePayoutAccountBalance(),
      walletReportRepository.getAggregates(dateRange),
      settingsRepository.getTdsPercentage(),
    ]);

    return {
      payoutProvider: activeProvider,
      payoutAccountBalance: info.balance,
      currency: info.currency,
      isPayoutConfigured: info.isConfigured,
      activeTdsPercentage,
      ...agg,
      appliedFilters: {
        status: filters.status ?? null,
        range: dateRange.preset,
        rangeLabel: dateRange.label,
        startDate: dateRange.startDateStr,
        endDate: dateRange.endDateStr,
      },
    };
  }

  async generateExportWorkbook(query: WalletReportExportQuery): Promise<{
    workbook: ExcelJS.Workbook;
    filename: string;
  }> {
    const dateRange = resolveReportDateRange(
      query.range ?? 'all',
      query.startDate,
      query.endDate
    );

    const [{ activeProvider, info }, agg, activeTdsPercentage, ...sheetRows] =
      await Promise.all([
        getLivePayoutAccountBalance(),
        walletReportRepository.getAggregates(dateRange),
        settingsRepository.getTdsPercentage(),
        ...query.datasets.map((dataset) => {
          if (dataset === 'wallet_credits') {
            return walletReportRepository.getWalletCredits(dateRange);
          }
          if (dataset === 'wallet_balances') {
            return walletReportRepository.getUserWalletBalances(dateRange);
          }
          if (dataset === 'withdrawals_pending') {
            return walletReportRepository.getWithdrawals(dateRange, { scope: 'pending' });
          }
          if (dataset === 'withdrawals_success') {
            return walletReportRepository.getWithdrawals(dateRange, { scope: 'success' });
          }
          if (dataset === 'withdrawals_failed') {
            return walletReportRepository.getWithdrawals(dateRange, { scope: 'failed' });
          }
          return walletReportRepository.getWithdrawals(dateRange, {
            scope: 'all',
            status: query.status,
          });
        }),
      ]);

    const workbook = createReportWorkbook('Wallet & Withdrawal Report');

    addSummarySheet(workbook, {
      sheetName: 'Summary',
      title: 'Accor Lubes — Wallet & Withdrawal Report',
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
        { label: 'Active Payout Provider', value: activeProvider.toUpperCase() },
        { label: 'Active TDS Rate', value: `${activeTdsPercentage.toFixed(2)}%` },
        {
          label: 'Exported Sheets',
          value: query.datasets.map((d) => DATASET_META[d].sheetName).join(', '),
        },
      ],
      kpis: [
        {
          label: `Wallet Balance (${activeProvider.toUpperCase()})`,
          value: info.balance,
          description: 'Live available payout account balance (₹)',
        },
        {
          label: 'Total Users Wallet Balance (₹)',
          value: agg.totalUserWalletBalance,
          description: `Remaining wallet balance across ${agg.totalWalletUsersCount} active users`,
        },
        {
          label: 'Total Users Redeemed Amount — Net Paid (₹)',
          value: agg.totalRedeemedNetAmount,
          description: `Actual amount transferred to users after TDS (${agg.totalRedeemedCount} successful payouts)`,
        },
        {
          label: 'Total TDS Deducted (₹)',
          value: agg.totalTdsDeducted,
          description: 'TDS deducted on successful withdrawals only (failed/rejected excluded)',
        },
        {
          label: 'Gross Withdrawals Successful (₹)',
          value: agg.totalRedeemedGrossAmount,
          description: 'Net Paid + TDS Deducted = Gross amount debited from user wallets',
        },
        {
          label: 'Total Money Credited to Wallets (₹)',
          value: agg.totalCreditsAmount,
          description: `${agg.totalCreditsCount} credit transactions in selected range`,
        },
        {
          label: 'Total QR Rewards Distributed (₹)',
          value: agg.totalRewardsDistributed,
          description: 'Wallet credits originating from QR code redemptions',
        },
        {
          label: 'Pending / Processing Withdrawals (Net ₹)',
          value: agg.pendingWithdrawalsAmount,
          description: `${agg.pendingWithdrawalsCount} requests in progress (pending TDS: ₹${agg.pendingTdsAmount.toFixed(2)})`,
        },
        {
          label: 'Failed / Rejected Withdrawals (₹)',
          value: agg.failedWithdrawalsAmount,
          description: `${agg.failedWithdrawalsCount} requests refunded in full to user wallets`,
        },
      ],
      notes: [
        'Reconciliation: Gross Successful Withdrawals = Net Paid Amount + Total TDS Deducted.',
        'Failed/rejected withdrawals are refunded in full (gross amount) and their TDS is excluded from TDS KPIs.',
        'Bank account numbers and UPI IDs are masked in exported spreadsheets for security.',
        'All dates and timestamps are formatted in Indian Standard Time (IST).',
      ],
    });

    query.datasets.forEach((dataset, index) => {
      const meta = DATASET_META[dataset];
      if (dataset === 'wallet_credits') {
        addDataSheet(workbook, {
          sheetName: meta.sheetName,
          columns: WALLET_CREDIT_COLUMNS,
          rows: sheetRows[index] as WalletCreditExportRow[],
          headerColor: meta.headerColor,
        });
      } else if (dataset === 'wallet_balances') {
        addDataSheet(workbook, {
          sheetName: meta.sheetName,
          columns: WALLET_BALANCE_COLUMNS,
          rows: sheetRows[index] as UserWalletBalanceExportRow[],
          headerColor: meta.headerColor,
        });
      } else {
        addDataSheet(workbook, {
          sheetName: meta.sheetName,
          columns: WITHDRAWAL_COLUMNS,
          rows: sheetRows[index] as WithdrawalExportRow[],
          headerColor: meta.headerColor,
        });
      }
    });

    const todayStr = formatIstDate(new Date());
    const filename = `wallet-withdrawal-report-${dateRange.preset}-${todayStr}.xlsx`;
    return { workbook, filename };
  }
}

export const walletReportService = new WalletReportService();
