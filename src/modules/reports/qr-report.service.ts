import { resolveReportDateRange } from './reports.date-range';
import { qrReportRepository } from './qr-report.repository';
import { QrReportFilters } from './qr-report.types';

export class QrReportService {
  async getKpis(filters: QrReportFilters) {
    const dateRange = resolveReportDateRange(
      filters.range ?? 'all',
      filters.startDate,
      filters.endDate
    );
    const kpis = await qrReportRepository.getKpis(filters, dateRange);
    return {
      ...kpis,
      appliedFilters: {
        status: filters.status ?? null,
        productId: filters.productId ?? null,
        range: dateRange.preset,
        rangeLabel: dateRange.label,
        startDate: dateRange.startDateStr,
        endDate: dateRange.endDateStr,
      },
    };
  }
}

export const qrReportService = new QrReportService();
