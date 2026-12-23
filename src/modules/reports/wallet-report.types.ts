import { ReportDateRangePreset } from './reports.date-range';

export const WALLET_REPORT_DATASETS = [
  'wallet_credits',
  'wallet_balances',
  'withdrawals_all',
  'withdrawals_pending',
  'withdrawals_success',
  'withdrawals_failed',
] as const;

export type WalletReportDataset = (typeof WALLET_REPORT_DATASETS)[number];

export interface WalletReportFilters {
  status?: 'pending' | 'processing' | 'success' | 'failed';
  range?: ReportDateRangePreset;
  startDate?: string;
  endDate?: string;
}

export interface WalletReportExportQuery extends WalletReportFilters {
  datasets: WalletReportDataset[];
}

export interface WalletReportKpis {
  payoutProvider: string;
  payoutAccountBalance: number;
  currency: string;
  isPayoutConfigured: boolean;
  totalUserWalletBalance: number;
  totalRedeemedNetAmount: number;
  totalRedeemedGrossAmount: number;
  totalRedeemedCount: number;
  totalTdsDeducted: number;
  activeTdsPercentage: number;

  // Extended summary stats for modal badges & Excel Summary sheet
  totalCreditsAmount: number;
  totalCreditsCount: number;
  totalRewardsDistributed: number;
  totalWalletUsersCount: number;
  totalWithdrawalsCount: number;
  pendingWithdrawalsCount: number;
  pendingWithdrawalsAmount: number;
  pendingTdsAmount: number;
  failedWithdrawalsCount: number;
  failedWithdrawalsAmount: number;
}

export interface WalletCreditExportRow {
  id: string;
  userId: string;
  userName: string | null;
  mobileNumber: string | null;
  userType: string | null;
  city: string | null;
  pincode: string | null;
  amount: number;
  referenceType: string | null;
  referenceId: string | null;
  remarks: string | null;
  createdAt: Date;
}

export interface UserWalletBalanceExportRow {
  userId: string;
  userName: string | null;
  mobileNumber: string | null;
  email: string | null;
  userType: string | null;
  garageRole: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  approvalStatus: string;
  isBlocked: boolean;
  walletBalance: number;
  rewardPoints: number;
  totalCredited: number;
  totalQrRewards: number;
  totalQrScans: number;
  totalWithdrawnGross: number;
  totalTdsDeducted: number;
  totalWithdrawnNet: number;
  pendingWithdrawalAmount: number;
  payoutMethod: string | null;
  lastActivityAt: Date | null;
}

export interface WithdrawalExportRow {
  id: string;
  transactionReference: string | null;
  provider: string | null;
  providerPayoutId: string | null;
  utrNumber: string | null;
  userId: string;
  userName: string | null;
  mobileNumber: string | null;
  userType: string | null;
  city: string | null;
  pincode: string | null;
  accountType: string | null;
  accountHolderName: string | null;
  bankName: string | null;
  accountNumber: string | null;
  ifscCode: string | null;
  upiId: string | null;
  grossAmount: number;
  tdsPercentage: number;
  tdsAmount: number;
  netAmount: number;
  status: string;
  remarks: string | null;
  adminNotes: string | null;
  reviewedByName: string | null;
  requestedAt: Date;
  processedAt: Date | null;
}
