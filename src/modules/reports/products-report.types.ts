import { ProductStatus, ProductType } from '../products/products.constants';
import { ReportDateRangePreset } from './reports.date-range';

export const PRODUCT_REPORT_DATASETS = [
  'performance',
  'all_products',
  'active_products',
  'inactive_products',
  'qr_generated_products',
] as const;

export type ProductReportDataset = (typeof PRODUCT_REPORT_DATASETS)[number];

export interface ProductReportFilters {
  productType?: ProductType;
  status?: ProductStatus;
  brand?: string;
  range?: ReportDateRangePreset;
  startDate?: string;
  endDate?: string;
}

export interface ProductReportExportQuery extends ProductReportFilters {
  datasets: ProductReportDataset[];
}

export interface ProductReportKpis {
  totalProducts: number;
  activeProducts: number;
  inactiveProducts: number;
  qrGeneratedProducts: number;
  totalQrsGenerated: number;
  totalQrsScanned: number;
  totalUnusedQrs: number;
  totalExpiredQrs: number;
  overallRedemptionRate: number;
  totalCashDistributed: number;
  totalPointsDistributed: number;
}

export interface ProductReportFilterOptions {
  brands: string[];
  productTypes: Array<{ label: string; value: ProductType }>;
}

export interface ProductReportRow {
  rank: number;
  id: string;
  skuCode: string;
  name: string;
  brand: string | null;
  productType: string | null;
  color: string | null;
  status: ProductStatus;
  description: string | null;
  imageUrl: string | null;

  totalBatches: number;
  activeBatches: number;
  totalQrsGenerated: number;
  totalQrsScanned: number;
  scannedOfGenerated: number;
  unusedQrs: number;
  expiredQrs: number;
  redemptionRate: number;

  uniqueScanners: number;
  cashDistributed: number;
  pointsDistributed: number;
  avgCashPerScan: number;
  firstScanAt: Date | null;
  lastScanAt: Date | null;
  topCity: string | null;
  topPincode: string | null;

  createdAt: Date;
  updatedAt: Date;
}
