import { ReportDateRangePreset } from './reports.date-range';

export const PARTNER_REPORT_DATASETS = [
  'users',
  'garage_owners',
  'workers',
  'pending_users',
  'blocked_users',
] as const;

export type PartnerReportDataset = (typeof PARTNER_REPORT_DATASETS)[number];

export interface PartnerReportFilters {
  city?: string;
  pincode?: string;
  range?: ReportDateRangePreset;
  startDate?: string;
  endDate?: string;
}

export interface PartnerReportExportQuery extends PartnerReportFilters {
  datasets: PartnerReportDataset[];
}

export interface PartnerReportKpis {
  totalUsers: number;
  totalGarageOwners: number;
  totalWorkers: number;
  totalPendingUsers: number;
  totalBlockedUsers: number;
  totalRejectedUsers: number;
  totalDealers: number;
}

export interface PartnerReportFilterOptions {
  cities: string[];
  pincodes: string[];
}

export interface PartnerReportExportRow {
  id: string;
  name: string | null;
  mobileNumber: string | null;
  email: string | null;
  userType: string | null;
  dateOfBirth: Date | string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  avatarUrl: string | null;

  garageId: string | null;
  garageRole: string | null;
  garageName: string | null;
  garageOwnerName: string | null;
  garageOwnerMobile: string | null;
  workersCount: number;

  approvalStatus: string;
  isVerified: boolean;
  isActive: boolean;
  isBlocked: boolean;
  profileCompleted: boolean;
  deletionRequestStatus: string | null;

  walletBalance: number;
  rewardPoints: number;
  totalQrScans: number;
  totalQrCashEarned: number;
  totalQrPointsEarned: number;
  lastScanAt: Date | null;

  totalWithdrawn: number;
  pendingWithdrawalAmount: number;
  totalWithdrawalRequests: number;
  successfulWithdrawals: number;
  failedWithdrawals: number;
  lastWithdrawalAt: Date | null;

  payoutMethod: string | null;
  payoutAccountHolder: string | null;
  payoutBankName: string | null;
  payoutAccountNumber: string | null;
  payoutIfscCode: string | null;
  payoutUpiId: string | null;

  totalGiftRequests: number;
  pendingGifts: number;
  giftedCount: number;
  rejectedGifts: number;
  totalPointsSpentOnGifts: number;

  aadhaarStatus: string | null;
  aadhaarNumber: string | null;
  aadhaarFrontUrl: string | null;
  aadhaarBackUrl: string | null;
  panStatus: string | null;
  panNumber: string | null;
  panFrontUrl: string | null;
  panBackUrl: string | null;

  createdAt: Date;
  updatedAt: Date;
}
