import { Response } from 'express';
import { getOptionalQueryParam } from '../../shared/utils/params';
import { sendSuccess } from '../../shared/utils/response';
import { AuthRequest } from '../auth/auth.types';
import {
  PartnerReportExportQuery,
  PartnerReportFilters,
} from './partners-report.types';
import { partnersReportService } from './partners-report.service';
import { sendExcelWorkbook } from './reports.excel';

export class ReportsController {
  async getPartnerKpis(req: AuthRequest, res: Response): Promise<void> {
    const filters = req.query as unknown as PartnerReportFilters;
    const result = await partnersReportService.getKpis(filters);
    sendSuccess(res, 'Partner report KPIs fetched successfully', result);
  }

  async getPartnerFilterOptions(req: AuthRequest, res: Response): Promise<void> {
    const city = getOptionalQueryParam(req.query.city);
    const result = await partnersReportService.getFilterOptions(city);
    sendSuccess(res, 'Partner report filter options fetched successfully', result);
  }

  async exportPartnerReport(req: AuthRequest, res: Response): Promise<void> {
    const query = req.query as unknown as PartnerReportExportQuery;
    const { workbook, filename } =
      await partnersReportService.generateExportWorkbook(query);
    await sendExcelWorkbook(res, workbook, filename);
  }
}

export const reportsController = new ReportsController();
