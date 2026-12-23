import ExcelJS from 'exceljs';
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
  REPORT_BORDER_COLOR,
  REPORT_THEME_COLOR,
  REPORT_THEME_LIGHT,
  REPORT_ZEBRA_BG,
  sanitizeExcelCellValue,
} from './reports.excel';
import { productsReportRepository } from './products-report.repository';
import {
  ProductReportDataset,
  ProductReportExportQuery,
  ProductReportFilters,
  ProductReportRow,
} from './products-report.types';

const DATASET_META: Record<
  ProductReportDataset,
  { sheetName: string; label: string; headerColor: string }
> = {
  performance: {
    sheetName: 'Product Performance',
    label: 'Product Performance & Scans',
    headerColor: '1A6B5C',
  },
  all_products: {
    sheetName: 'All Products',
    label: 'All Products Master Data',
    headerColor: '1D4ED8',
  },
  active_products: {
    sheetName: 'Active Products',
    label: 'Active Products',
    headerColor: '0F766E',
  },
  inactive_products: {
    sheetName: 'Inactive Products',
    label: 'Inactive Products',
    headerColor: 'B45309',
  },
  qr_generated_products: {
    sheetName: 'QR Generated Products',
    label: 'QR Generated Products',
    headerColor: '4338CA',
  },
};

function formatProductType(value: string | null | undefined): string {
  if (!value) return 'N/A';
  return value
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatTitleCase(value: string | null | undefined): string {
  if (!value) return 'N/A';
  return value
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

const PERFORMANCE_COLUMNS: ExcelColumnDef<ProductReportRow>[] = [
  { header: 'Rank', key: 'rank', width: 8, align: 'center', numFmt: '#,##0', accessor: (r) => r.rank },
  { header: 'Product ID', key: 'id', width: 38, accessor: (r) => r.id },
  { header: 'SKU Code', key: 'skuCode', width: 20, accessor: (r) => r.skuCode },
  { header: 'Product Name', key: 'name', width: 26, accessor: (r) => r.name || 'N/A' },
  { header: 'Brand', key: 'brand', width: 18, accessor: (r) => r.brand || 'N/A' },
  { header: 'Product Type', key: 'productType', width: 16, accessor: (r) => formatProductType(r.productType) },
  { header: 'Color', key: 'color', width: 20, accessor: (r) => formatTitleCase(r.color) },
  { header: 'Status', key: 'status', width: 12, align: 'center', accessor: (r) => formatTitleCase(r.status) },
  { header: 'Total Batches', key: 'totalBatches', width: 14, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalBatches },
  { header: 'Active Batches', key: 'activeBatches', width: 14, numFmt: '#,##0', align: 'right', accessor: (r) => r.activeBatches },
  { header: 'Total QRs Generated', key: 'totalQrsGenerated', width: 19, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalQrsGenerated },
  { header: 'QRs Scanned / Redeemed', key: 'totalQrsScanned', width: 22, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalQrsScanned },
  { header: 'Unused QRs', key: 'unusedQrs', width: 13, numFmt: '#,##0', align: 'right', accessor: (r) => r.unusedQrs },
  { header: 'Expired QRs', key: 'expiredQrs', width: 13, numFmt: '#,##0', align: 'right', accessor: (r) => r.expiredQrs },
  { header: 'Redemption Rate (%)', key: 'redemptionRate', width: 18, numFmt: '0.00"%"', align: 'right', accessor: (r) => r.redemptionRate },
  { header: 'Unique Scanners', key: 'uniqueScanners', width: 16, numFmt: '#,##0', align: 'right', accessor: (r) => r.uniqueScanners },
  { header: 'Cash Distributed (₹)', key: 'cashDistributed', width: 20, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.cashDistributed },
  { header: 'Reward Points Distributed', key: 'pointsDistributed', width: 22, numFmt: '#,##0', align: 'right', accessor: (r) => r.pointsDistributed },
  { header: 'Avg Cash per Scan (₹)', key: 'avgCashPerScan', width: 20, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.avgCashPerScan },
  { header: 'Top City', key: 'topCity', width: 18, accessor: (r) => r.topCity || 'N/A' },
  { header: 'Top Pincode', key: 'topPincode', width: 14, accessor: (r) => r.topPincode || 'N/A' },
  { header: 'First Scan Date (IST)', key: 'firstScanAt', width: 22, accessor: (r) => formatIstDateTime(r.firstScanAt) || 'N/A' },
  { header: 'Last Scan Date (IST)', key: 'lastScanAt', width: 22, accessor: (r) => formatIstDateTime(r.lastScanAt) || 'N/A' },
  { header: 'Description', key: 'description', width: 32, accessor: (r) => r.description || 'N/A' },
  { header: 'Image URL', key: 'imageUrl', width: 30, accessor: (r) => r.imageUrl || 'N/A' },
  { header: 'Created Date (IST)', key: 'createdAt', width: 22, accessor: (r) => formatIstDateTime(r.createdAt) },
  { header: 'Last Updated (IST)', key: 'updatedAt', width: 22, accessor: (r) => formatIstDateTime(r.updatedAt) },
];

const MASTER_PRODUCT_COLUMNS: ExcelColumnDef<ProductReportRow>[] = [
  { header: 'S.No', key: 'sno', width: 8, align: 'center', accessor: (_r, i) => i + 1 },
  { header: 'Product ID', key: 'id', width: 38, accessor: (r) => r.id },
  { header: 'SKU Code', key: 'skuCode', width: 20, accessor: (r) => r.skuCode },
  { header: 'Product Name', key: 'name', width: 26, accessor: (r) => r.name || 'N/A' },
  { header: 'Brand', key: 'brand', width: 18, accessor: (r) => r.brand || 'N/A' },
  { header: 'Product Type', key: 'productType', width: 16, accessor: (r) => formatProductType(r.productType) },
  { header: 'Color', key: 'color', width: 20, accessor: (r) => formatTitleCase(r.color) },
  { header: 'Status', key: 'status', width: 12, align: 'center', accessor: (r) => formatTitleCase(r.status) },
  { header: 'Total Batches', key: 'totalBatches', width: 14, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalBatches },
  { header: 'Total QRs Generated', key: 'totalQrsGenerated', width: 19, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalQrsGenerated },
  { header: 'QRs Scanned', key: 'totalQrsScanned', width: 15, numFmt: '#,##0', align: 'right', accessor: (r) => r.totalQrsScanned },
  { header: 'Unused QRs', key: 'unusedQrs', width: 13, numFmt: '#,##0', align: 'right', accessor: (r) => r.unusedQrs },
  { header: 'Expired QRs', key: 'expiredQrs', width: 13, numFmt: '#,##0', align: 'right', accessor: (r) => r.expiredQrs },
  { header: 'Redemption Rate (%)', key: 'redemptionRate', width: 18, numFmt: '0.00"%"', align: 'right', accessor: (r) => r.redemptionRate },
  { header: 'Cash Distributed (₹)', key: 'cashDistributed', width: 20, numFmt: '₹#,##0.00', align: 'right', accessor: (r) => r.cashDistributed },
  { header: 'Reward Points Distributed', key: 'pointsDistributed', width: 22, numFmt: '#,##0', align: 'right', accessor: (r) => r.pointsDistributed },
  { header: 'Description', key: 'description', width: 32, accessor: (r) => r.description || 'N/A' },
  { header: 'Image URL', key: 'imageUrl', width: 30, accessor: (r) => r.imageUrl || 'N/A' },
  { header: 'Created Date (IST)', key: 'createdAt', width: 22, accessor: (r) => formatIstDateTime(r.createdAt) },
  { header: 'Last Updated (IST)', key: 'updatedAt', width: 22, accessor: (r) => formatIstDateTime(r.updatedAt) },
];

function appendTopProductsTable(
  sheet: ExcelJS.Worksheet,
  topProducts: ProductReportRow[]
) {
  if (topProducts.length === 0) return;

  let startRow = sheet.lastRow ? sheet.lastRow.number + 2 : 1;
  sheet.mergeCells(`A${startRow}:C${startRow}`);
  const heading = sheet.getCell(`A${startRow}`);
  heading.value = 'TOP 5 PERFORMING PRODUCTS (BY SCANNED QRS)';
  heading.font = { size: 11, bold: true, color: { argb: `FF${REPORT_THEME_COLOR}` } };
  heading.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: `FF${REPORT_THEME_LIGHT}` },
  };
  heading.alignment = { vertical: 'middle', indent: 1 };
  sheet.getRow(startRow).height = 24;
  startRow++;

  const border: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: `FF${REPORT_BORDER_COLOR}` } },
    left: { style: 'thin', color: { argb: `FF${REPORT_BORDER_COLOR}` } },
    bottom: { style: 'thin', color: { argb: `FF${REPORT_BORDER_COLOR}` } },
    right: { style: 'thin', color: { argb: `FF${REPORT_BORDER_COLOR}` } },
  };

  const hdr = sheet.getRow(startRow);
  hdr.getCell(1).value = 'PRODUCT (SKU)';
  hdr.getCell(2).value = 'QRS SCANNED';
  hdr.getCell(3).value = 'CASH DISTRIBUTED / REDEMPTION RATE';
  [1, 2, 3].forEach((c) => {
    const cell = hdr.getCell(c);
    cell.font = { size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: `FF${REPORT_THEME_COLOR}` },
    };
    cell.border = border;
    cell.alignment = {
      vertical: 'middle',
      horizontal: c === 2 ? 'right' : 'left',
      indent: c === 2 ? 0 : 1,
    };
  });
  hdr.height = 22;
  startRow++;

  topProducts.slice(0, 5).forEach((prod, idx) => {
    const row = sheet.getRow(startRow);
    const bg = idx % 2 === 1 ? REPORT_ZEBRA_BG : 'FFFFFFFF';
    row.getCell(1).value = sanitizeExcelCellValue(`${prod.name || prod.skuCode} (${prod.skuCode})`);
    row.getCell(2).value = prod.totalQrsScanned;
    row.getCell(2).numFmt = '#,##0';
    row.getCell(3).value = sanitizeExcelCellValue(
      `₹${prod.cashDistributed.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}  |  ${prod.redemptionRate.toFixed(2)}% redeemed`
    );
    [1, 2, 3].forEach((c) => {
      const cell = row.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${bg}` } };
      cell.border = border;
      cell.font = { size: 10, bold: c === 2, color: { argb: 'FF1E293B' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: c === 2 ? 'right' : 'left',
        indent: c === 2 ? 0 : 1,
      };
    });
    row.height = 20;
    startRow++;
  });
}

export class ProductsReportService {
  async getKpis(filters: ProductReportFilters) {
    const dateRange = resolveReportDateRange(
      filters.range ?? 'all',
      filters.startDate,
      filters.endDate
    );
    const kpis = await productsReportRepository.getKpis(filters, dateRange);
    return {
      ...kpis,
      appliedFilters: {
        productType: filters.productType ?? null,
        status: filters.status ?? null,
        brand: filters.brand ?? null,
        range: dateRange.preset,
        rangeLabel: dateRange.label,
        startDate: dateRange.startDateStr,
        endDate: dateRange.endDateStr,
      },
    };
  }

  async getFilterOptions() {
    return productsReportRepository.getFilterOptions();
  }

  async generateExportWorkbook(query: ProductReportExportQuery): Promise<{
    workbook: ExcelJS.Workbook;
    filename: string;
  }> {
    const dateRange = resolveReportDateRange(
      query.range ?? 'all',
      query.startDate,
      query.endDate
    );

    const perfIncluded = query.datasets.includes('performance');

    const [kpis, topProductsFallback, ...datasetRows] = await Promise.all([
      productsReportRepository.getKpis(query, dateRange),
      perfIncluded
        ? Promise.resolve([] as ProductReportRow[])
        : productsReportRepository.getProductRowsByDataset('performance', query, dateRange),
      ...query.datasets.map((dataset) =>
        productsReportRepository.getProductRowsByDataset(dataset, query, dateRange)
      ),
    ]);

    const perfIdx = query.datasets.indexOf('performance');
    const topProducts = (
      perfIdx >= 0 ? datasetRows[perfIdx] : topProductsFallback
    ).filter((r) => r.totalQrsScanned > 0 || r.totalQrsGenerated > 0);

    const workbook = createReportWorkbook('Product Report');

    const summarySheet = addSummarySheet(workbook, {
      sheetName: 'Summary',
      title: 'Accor Lubes — Product Performance Report',
      subtitle: `Generated on ${formatIstDateTime(new Date())} (IST)`,
      metadata: [
        { label: 'Date Range (QR & Scans)', value: dateRange.label },
        {
          label: 'Date Window (IST)',
          value:
            dateRange.startDateStr && dateRange.endDateStr
              ? `${dateRange.startDateStr} to ${dateRange.endDateStr}`
              : 'All Time',
        },
        {
          label: 'Product Type Filter',
          value: query.productType ? formatProductType(query.productType) : 'All Types',
        },
        { label: 'Brand Filter', value: query.brand ?? 'All Brands' },
        {
          label: 'Status Filter',
          value: query.status ? formatTitleCase(query.status) : 'All Statuses',
        },
        {
          label: 'Exported Sheets',
          value: query.datasets.map((d) => DATASET_META[d].sheetName).join(', '),
        },
      ],
      kpis: [
        {
          label: 'Total Products',
          value: kpis.totalProducts,
          description: 'All catalog products matching selected type & brand filters',
        },
        {
          label: 'Active Products',
          value: kpis.activeProducts,
          description: 'Products with status = active',
        },
        {
          label: 'Inactive Products',
          value: kpis.inactiveProducts,
          description: 'Products with status = inactive',
        },
        {
          label: 'QR Generated Products',
          value: kpis.qrGeneratedProducts,
          description: 'Distinct products that have at least one generated QR batch/code in range',
        },
        {
          label: 'Total QRs Generated',
          value: kpis.totalQrsGenerated,
          description: 'Total individual QR codes generated in selected range',
        },
        {
          label: 'Total QRs Scanned / Redeemed',
          value: kpis.totalQrsScanned,
          description: 'Total QR code redemptions recorded in selected range',
        },
        {
          label: 'Total Unused QRs',
          value: kpis.totalUnusedQrs,
          description: 'Unredeemed, non-expired QR codes generated in selected range',
        },
        {
          label: 'Total Expired QRs',
          value: kpis.totalExpiredQrs,
          description: 'Unredeemed QR codes past their batch end_date',
        },
        {
          label: 'Total Reward Points Distributed',
          value: kpis.totalPointsDistributed,
          description: 'Total reward points distributed via product QR scans in range',
        },
      ],
      notes: [
        `Overall Redemption Rate (of QRs generated in range): ${kpis.overallRedemptionRate.toFixed(2)}%`,
        `Total Cash Distributed via QR scans in range: ₹${kpis.totalCashDistributed.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        'Total / Active / Inactive Products reflect catalog totals; QR Generated Products and scan metrics respect the selected date range.',
        'Product Performance sheet is ranked by QRs Scanned DESC, Cash Distributed DESC, then QRs Generated DESC.',
        'All dates and timestamps are formatted in Indian Standard Time (IST).',
      ],
    });

    appendTopProductsTable(summarySheet, topProducts);

    query.datasets.forEach((dataset, index) => {
      const meta = DATASET_META[dataset];
      const columns =
        dataset === 'performance' || dataset === 'qr_generated_products'
          ? PERFORMANCE_COLUMNS
          : MASTER_PRODUCT_COLUMNS;

      addDataSheet(workbook, {
        sheetName: meta.sheetName,
        columns,
        rows: datasetRows[index],
        headerColor: meta.headerColor,
        emptyMessage: `No ${meta.label.toLowerCase()} found matching the selected filters.`,
      });
    });

    const todayStr = formatIstDate(new Date());
    const typeSlug = query.productType ? `-${query.productType}` : '';
    const brandSlug = query.brand
      ? `-${query.brand.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
      : '';
    const filename = `product-report-${dateRange.preset}${typeSlug}${brandSlug}-${todayStr}.xlsx`;

    return { workbook, filename };
  }
}

export const productsReportService = new ProductsReportService();
