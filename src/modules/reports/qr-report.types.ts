import { ReportDateRangePreset } from './reports.date-range';

export type QrReportBatchStatus = 'active' | 'inactive' | 'draft' | 'generated';

export interface QrReportFilters {
  status?: QrReportBatchStatus;
  productId?: string;
  range?: ReportDateRangePreset;
  startDate?: string;
  endDate?: string;
}

export interface QrReportKpis {
  totalGenerated: number;
  totalScanned: number;
  totalRedeemed: number;
  totalRedeemedAmount: number;
  totalUnused: number;
  totalExpired: number;
  totalCashCredited: number;
  totalPointsCredited: number;
  totalBatches: number;
  activeBatches: number;
  expiredBatches: number;
}
