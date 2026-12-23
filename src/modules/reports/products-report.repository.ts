import pool from '../../database/connection';
import { PRODUCT_TYPES, ProductStatus } from '../products/products.constants';
import { ResolvedDateRange } from './reports.date-range';
import {
  ProductReportDataset,
  ProductReportFilterOptions,
  ProductReportFilters,
  ProductReportKpis,
  ProductReportRow,
} from './products-report.types';

interface ProductKpiDbRow {
  total_products: string;
  active_products: string;
  inactive_products: string;
  qr_generated_products: string;
  total_qrs_generated: string;
  total_qrs_scanned: string;
  total_unused_qrs: string;
  total_expired_qrs: string;
  scanned_of_generated: string;
  total_cash_distributed: string;
  total_points_distributed: string;
}

interface ProductReportDbRow {
  id: string;
  sku_code: string;
  name: string;
  brand: string | null;
  product_type: string | null;
  color: string | null;
  status: ProductStatus;
  description: string | null;
  image_url: string | null;
  total_batches: string | number;
  active_batches: string | number;
  total_qrs_generated: string | number;
  total_qrs_scanned: string | number;
  scanned_of_generated: string | number;
  unused_qrs: string | number;
  expired_qrs: string | number;
  unique_scanners: string | number;
  cash_distributed: string | number;
  points_distributed: string | number;
  first_scan_at: Date | null;
  last_scan_at: Date | null;
  top_city: string | null;
  top_pincode: string | null;
  created_at: Date;
  updated_at: Date;
}

function formatProductTypeLabel(type: string): string {
  return type
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function buildProductWhere(
  filters: ProductReportFilters,
  values: unknown[],
  startIndex: number,
  options?: { ignoreStatus?: boolean }
): { clause: string; nextIndex: number } {
  const conditions: string[] = [];
  let idx = startIndex;

  if (filters.productType) {
    conditions.push(`p.product_type = $${idx++}`);
    values.push(filters.productType);
  }
  if (filters.brand?.trim()) {
    conditions.push(`LOWER(TRIM(p.brand)) = LOWER(TRIM($${idx++}))`);
    values.push(filters.brand.trim());
  }
  if (!options?.ignoreStatus && filters.status) {
    conditions.push(`p.status = $${idx++}`);
    values.push(filters.status);
  }

  return {
    clause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    nextIndex: idx,
  };
}

function buildDateConditions(
  columnSql: string,
  dateRange: ResolvedDateRange,
  values: unknown[],
  startIndex: number
): { conditions: string[]; nextIndex: number } {
  const conditions: string[] = [];
  let idx = startIndex;
  if (dateRange.startDate) {
    conditions.push(`${columnSql} >= $${idx++}::timestamp`);
    values.push(dateRange.startDate.toISOString());
  }
  if (dateRange.endDate) {
    conditions.push(`${columnSql} <= $${idx++}::timestamp`);
    values.push(dateRange.endDate.toISOString());
  }
  return { conditions, nextIndex: idx };
}

function mapReportRow(row: ProductReportDbRow, index: number): ProductReportRow {
  const totalQrsGenerated = Number(row.total_qrs_generated ?? 0);
  const totalQrsScanned = Number(row.total_qrs_scanned ?? 0);
  const scannedOfGenerated = Number(row.scanned_of_generated ?? 0);
  const cashDistributed = Number(row.cash_distributed ?? 0);

  const redemptionRate =
    totalQrsGenerated > 0
      ? Math.min(100, Number(((scannedOfGenerated / totalQrsGenerated) * 100).toFixed(2)))
      : 0;
  const avgCashPerScan =
    totalQrsScanned > 0
      ? Number((cashDistributed / totalQrsScanned).toFixed(2))
      : 0;

  return {
    rank: index + 1,
    id: row.id,
    skuCode: row.sku_code,
    name: row.name,
    brand: row.brand,
    productType: row.product_type,
    color: row.color,
    status: row.status,
    description: row.description,
    imageUrl: row.image_url,
    totalBatches: Number(row.total_batches ?? 0),
    activeBatches: Number(row.active_batches ?? 0),
    totalQrsGenerated,
    totalQrsScanned,
    scannedOfGenerated,
    unusedQrs: Number(row.unused_qrs ?? 0),
    expiredQrs: Number(row.expired_qrs ?? 0),
    redemptionRate,
    uniqueScanners: Number(row.unique_scanners ?? 0),
    cashDistributed,
    pointsDistributed: Number(row.points_distributed ?? 0),
    avgCashPerScan,
    firstScanAt: row.first_scan_at,
    lastScanAt: row.last_scan_at,
    topCity: row.top_city,
    topPincode: row.top_pincode,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const productsReportRepository = {
  getFilterOptions: async (): Promise<ProductReportFilterOptions> => {
    const brandsResult = await pool.query<{ brand: string }>(
      `SELECT DISTINCT TRIM(brand) AS brand
       FROM products
       WHERE brand IS NOT NULL AND TRIM(brand) <> ''
       ORDER BY brand ASC`
    );

    return {
      brands: brandsResult.rows.map((r) => r.brand),
      productTypes: PRODUCT_TYPES.map((value) => ({
        label: formatProductTypeLabel(value),
        value,
      })),
    };
  },

  /**
   * KPIs 1-3 (Total / Active / Inactive) reflect the catalog filtered by productType & brand.
   * KPI 4 (QR Generated Products) and scan/generation totals respect the selected date range.
   */
  getKpis: async (
    filters: ProductReportFilters,
    dateRange: ResolvedDateRange
  ): Promise<ProductReportKpis> => {
    const values: unknown[] = [];
    let idx = 1;

    const batchDate = buildDateConditions('qb.created_at', dateRange, values, idx);
    idx = batchDate.nextIndex;
    const qrDate = buildDateConditions('qc.created_at', dateRange, values, idx);
    idx = qrDate.nextIndex;
    const scanDate = buildDateConditions('rt.redeemed_at', dateRange, values, idx);
    idx = scanDate.nextIndex;

    const productWhere = buildProductWhere(filters, values, idx, {
      ignoreStatus: true,
    });
    idx = productWhere.nextIndex;

    const batchWhereSql =
      batchDate.conditions.length > 0
        ? `WHERE ${batchDate.conditions.join(' AND ')}`
        : '';
    const qrWhereSql =
      qrDate.conditions.length > 0
        ? `WHERE ${qrDate.conditions.join(' AND ')}`
        : '';
    const scanWhereSql =
      scanDate.conditions.length > 0
        ? `WHERE ${scanDate.conditions.join(' AND ')}`
        : '';

    const result = await pool.query<ProductKpiDbRow>(
      `WITH batch_agg AS (
         SELECT
           qb.product_id,
           COUNT(*) FILTER (WHERE qb.generated_count > 0 OR qb.status = 'generated')::int AS generated_batches
         FROM qr_batches qb
         ${batchWhereSql}
         GROUP BY qb.product_id
       ),
       qr_agg AS (
         SELECT
           qc.product_id,
           COUNT(*)::int AS generated_qrs,
           COUNT(*) FILTER (WHERE qc.redeemed = true)::int AS scanned_of_generated,
           COUNT(*) FILTER (
             WHERE qc.redeemed = false
               AND (qb.end_date IS NULL OR qb.end_date >= CURRENT_DATE)
           )::int AS unused_qrs,
           COUNT(*) FILTER (
             WHERE qc.redeemed = false
               AND qb.end_date IS NOT NULL
               AND qb.end_date < CURRENT_DATE
           )::int AS expired_qrs
         FROM qr_codes qc
         LEFT JOIN qr_batches qb ON qb.id = qc.batch_id
         ${qrWhereSql}
         GROUP BY qc.product_id
       ),
       scan_agg AS (
         SELECT
           rt.product_id,
           COUNT(*)::int AS scanned_qrs,
           COALESCE(SUM(rt.wallet_amount), 0) AS cash_distributed,
           COALESCE(SUM(rt.reward_points), 0)::int AS points_distributed
         FROM redemption_transactions rt
         ${scanWhereSql}
         GROUP BY rt.product_id
       )
       SELECT
         COUNT(p.id)::text AS total_products,
         COUNT(p.id) FILTER (WHERE p.status = 'active')::text AS active_products,
         COUNT(p.id) FILTER (WHERE p.status = 'inactive')::text AS inactive_products,
         COUNT(p.id) FILTER (
           WHERE COALESCE(ba.generated_batches, 0) > 0
              OR COALESCE(qa.generated_qrs, 0) > 0
         )::text AS qr_generated_products,
         COALESCE(SUM(COALESCE(qa.generated_qrs, 0)), 0)::text AS total_qrs_generated,
         COALESCE(SUM(COALESCE(sa.scanned_qrs, 0)), 0)::text AS total_qrs_scanned,
         COALESCE(SUM(COALESCE(qa.unused_qrs, 0)), 0)::text AS total_unused_qrs,
         COALESCE(SUM(COALESCE(qa.expired_qrs, 0)), 0)::text AS total_expired_qrs,
         COALESCE(SUM(COALESCE(qa.scanned_of_generated, 0)), 0)::text AS scanned_of_generated,
         COALESCE(SUM(COALESCE(sa.cash_distributed, 0)), 0)::text AS total_cash_distributed,
         COALESCE(SUM(COALESCE(sa.points_distributed, 0)), 0)::text AS total_points_distributed
       FROM products p
       LEFT JOIN batch_agg ba ON ba.product_id = p.id
       LEFT JOIN qr_agg qa ON qa.product_id = p.id
       LEFT JOIN scan_agg sa ON sa.product_id = p.id
       ${productWhere.clause}`,
      values
    );

    const row = result.rows[0];
    const totalQrsGenerated = Number(row?.total_qrs_generated ?? 0);
    const scannedOfGenerated = Number(row?.scanned_of_generated ?? 0);
    const overallRedemptionRate =
      totalQrsGenerated > 0
        ? Math.min(100, Number(((scannedOfGenerated / totalQrsGenerated) * 100).toFixed(2)))
        : 0;

    return {
      totalProducts: Number(row?.total_products ?? 0),
      activeProducts: Number(row?.active_products ?? 0),
      inactiveProducts: Number(row?.inactive_products ?? 0),
      qrGeneratedProducts: Number(row?.qr_generated_products ?? 0),
      totalQrsGenerated,
      totalQrsScanned: Number(row?.total_qrs_scanned ?? 0),
      totalUnusedQrs: Number(row?.total_unused_qrs ?? 0),
      totalExpiredQrs: Number(row?.total_expired_qrs ?? 0),
      overallRedemptionRate,
      totalCashDistributed: Number(row?.total_cash_distributed ?? 0),
      totalPointsDistributed: Number(row?.total_points_distributed ?? 0),
    };
  },

  getProductRowsByDataset: async (
    dataset: ProductReportDataset,
    filters: ProductReportFilters,
    dateRange: ResolvedDateRange
  ): Promise<ProductReportRow[]> => {
    const values: unknown[] = [];
    let idx = 1;

    const batchDate = buildDateConditions('qb.created_at', dateRange, values, idx);
    idx = batchDate.nextIndex;
    const qrDate = buildDateConditions('qc.created_at', dateRange, values, idx);
    idx = qrDate.nextIndex;
    const scanDate = buildDateConditions('rt.redeemed_at', dateRange, values, idx);
    idx = scanDate.nextIndex;

    const extraConditions: string[] = [];
    if (filters.productType) {
      extraConditions.push(`p.product_type = $${idx++}`);
      values.push(filters.productType);
    }
    if (filters.brand?.trim()) {
      extraConditions.push(`LOWER(TRIM(p.brand)) = LOWER(TRIM($${idx++}))`);
      values.push(filters.brand.trim());
    }

    if (dataset === 'active_products') {
      extraConditions.push(`p.status = 'active'`);
    } else if (dataset === 'inactive_products') {
      extraConditions.push(`p.status = 'inactive'`);
    } else if (filters.status) {
      extraConditions.push(`p.status = $${idx++}`);
      values.push(filters.status);
    }

    if (dataset === 'qr_generated_products') {
      extraConditions.push(
        `(COALESCE(ba.generated_batches, 0) > 0 OR COALESCE(qa.total_qrs_generated, 0) > 0)`
      );
    }

    const batchWhereSql =
      batchDate.conditions.length > 0
        ? `WHERE ${batchDate.conditions.join(' AND ')}`
        : '';
    const qrWhereSql =
      qrDate.conditions.length > 0
        ? `WHERE ${qrDate.conditions.join(' AND ')}`
        : '';
    const scanWhereSql =
      scanDate.conditions.length > 0
        ? `WHERE ${scanDate.conditions.join(' AND ')}`
        : '';
    const topGeoConditions = [...scanDate.conditions];
    const cityGeoWhere = `WHERE ${[...topGeoConditions, `u.city IS NOT NULL AND TRIM(u.city) <> ''`].join(' AND ')}`;
    const pinGeoWhere = `WHERE ${[...topGeoConditions, `u.pincode IS NOT NULL AND TRIM(u.pincode) <> ''`].join(' AND ')}`;

    const outerWhere =
      extraConditions.length > 0 ? `WHERE ${extraConditions.join(' AND ')}` : '';

    const orderBy =
      dataset === 'performance' || dataset === 'qr_generated_products'
        ? `ORDER BY COALESCE(sa.total_qrs_scanned, 0) DESC, COALESCE(sa.cash_distributed, 0) DESC, COALESCE(qa.total_qrs_generated, 0) DESC, p.created_at DESC`
        : `ORDER BY p.created_at DESC`;

    const result = await pool.query<ProductReportDbRow>(
      `WITH batch_agg AS (
         SELECT
           qb.product_id,
           COUNT(*)::int AS total_batches,
           COUNT(*) FILTER (WHERE qb.active = true)::int AS active_batches,
           COUNT(*) FILTER (WHERE qb.generated_count > 0 OR qb.status = 'generated')::int AS generated_batches
         FROM qr_batches qb
         ${batchWhereSql}
         GROUP BY qb.product_id
       ),
       qr_agg AS (
         SELECT
           qc.product_id,
           COUNT(*)::int AS total_qrs_generated,
           COUNT(*) FILTER (WHERE qc.redeemed = true)::int AS scanned_of_generated,
           COUNT(*) FILTER (
             WHERE qc.redeemed = false
               AND (qb.end_date IS NULL OR qb.end_date >= CURRENT_DATE)
           )::int AS unused_qrs,
           COUNT(*) FILTER (
             WHERE qc.redeemed = false
               AND qb.end_date IS NOT NULL
               AND qb.end_date < CURRENT_DATE
           )::int AS expired_qrs
         FROM qr_codes qc
         LEFT JOIN qr_batches qb ON qb.id = qc.batch_id
         ${qrWhereSql}
         GROUP BY qc.product_id
       ),
       scan_agg AS (
         SELECT
           rt.product_id,
           COUNT(*)::int AS total_qrs_scanned,
           COUNT(DISTINCT rt.user_id)::int AS unique_scanners,
           COALESCE(SUM(rt.wallet_amount), 0) AS cash_distributed,
           COALESCE(SUM(rt.reward_points), 0)::int AS points_distributed,
           MIN(rt.redeemed_at) AS first_scan_at,
           MAX(rt.redeemed_at) AS last_scan_at
         FROM redemption_transactions rt
         ${scanWhereSql}
         GROUP BY rt.product_id
       ),
       top_city_agg AS (
         SELECT DISTINCT ON (rt.product_id)
           rt.product_id,
           TRIM(u.city) AS top_city
         FROM redemption_transactions rt
         INNER JOIN users u ON u.id = rt.user_id
         ${cityGeoWhere}
         GROUP BY rt.product_id, TRIM(u.city)
         ORDER BY rt.product_id, COUNT(*) DESC, TRIM(u.city) ASC
       ),
       top_pin_agg AS (
         SELECT DISTINCT ON (rt.product_id)
           rt.product_id,
           TRIM(u.pincode) AS top_pincode
         FROM redemption_transactions rt
         INNER JOIN users u ON u.id = rt.user_id
         ${pinGeoWhere}
         GROUP BY rt.product_id, TRIM(u.pincode)
         ORDER BY rt.product_id, COUNT(*) DESC, TRIM(u.pincode) ASC
       )
       SELECT
         p.id,
         p.sku_code,
         p.name,
         p.brand,
         p.product_type,
         p.color,
         p.status,
         p.description,
         p.image_url,
         COALESCE(ba.total_batches, 0) AS total_batches,
         COALESCE(ba.active_batches, 0) AS active_batches,
         COALESCE(qa.total_qrs_generated, 0) AS total_qrs_generated,
         COALESCE(sa.total_qrs_scanned, 0) AS total_qrs_scanned,
         COALESCE(qa.scanned_of_generated, 0) AS scanned_of_generated,
         COALESCE(qa.unused_qrs, 0) AS unused_qrs,
         COALESCE(qa.expired_qrs, 0) AS expired_qrs,
         COALESCE(sa.unique_scanners, 0) AS unique_scanners,
         COALESCE(sa.cash_distributed, 0) AS cash_distributed,
         COALESCE(sa.points_distributed, 0) AS points_distributed,
         sa.first_scan_at,
         sa.last_scan_at,
         tca.top_city,
         tpa.top_pincode,
         p.created_at,
         p.updated_at
       FROM products p
       LEFT JOIN batch_agg ba ON ba.product_id = p.id
       LEFT JOIN qr_agg qa ON qa.product_id = p.id
       LEFT JOIN scan_agg sa ON sa.product_id = p.id
       LEFT JOIN top_city_agg tca ON tca.product_id = p.id
       LEFT JOIN top_pin_agg tpa ON tpa.product_id = p.id
       ${outerWhere}
       ${orderBy}`,
      values
    );

    return result.rows.map(mapReportRow);
  },
};
