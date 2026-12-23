import { Response } from 'express';
import { getOptionalQueryParam } from '../../shared/utils/params';
import { sendSuccess } from '../../shared/utils/response';
import { AuthRequest } from '../auth/auth.types';
import {
  PartnerReportExportQuery,
  PartnerReportFilters,
} from './partners-report.types';
import { partnersReportService } from './partners-report.service';
import {
  ProductReportExportQuery,
  ProductReportFilters,
} from './products-report.types';
import { productsReportService } from './products-report.service';
import { QrReportFilters } from './qr-report.types';
import { qrReportService } from './qr-report.service';
import {
  WalletReportExportQuery,
  WalletReportFilters,
} from './wallet-report.types';
import { walletReportService } from './wallet-report.service';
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

  async getProductKpis(req: AuthRequest, res: Response): Promise<void> {
    const filters = req.query as unknown as ProductReportFilters;
    const result = await productsReportService.getKpis(filters);
    sendSuccess(res, 'Product report KPIs fetched successfully', result);
  }

  async getProductFilterOptions(_req: AuthRequest, res: Response): Promise<void> {
    const result = await productsReportService.getFilterOptions();
    sendSuccess(res, 'Product report filter options fetched successfully', result);
  }

  async exportProductReport(req: AuthRequest, res: Response): Promise<void> {
    const query = req.query as unknown as ProductReportExportQuery;
    const { workbook, filename } =
      await productsReportService.generateExportWorkbook(query);
    await sendExcelWorkbook(res, workbook, filename);
  }

  async getQrKpis(req: AuthRequest, res: Response): Promise<void> {
    const filters = req.query as unknown as QrReportFilters;
    const result = await qrReportService.getKpis(filters);
    sendSuccess(res, 'QR report KPIs fetched successfully', result);
  }

  async getWalletKpis(req: AuthRequest, res: Response): Promise<void> {
    const filters = req.query as unknown as WalletReportFilters;
    const result = await walletReportService.getKpis(filters);
    sendSuccess(res, 'Wallet report KPIs fetched successfully', result);
  }

  async exportWalletReport(req: AuthRequest, res: Response): Promise<void> {
    const query = req.query as unknown as WalletReportExportQuery;
    const { workbook, filename } =
      await walletReportService.generateExportWorkbook(query);
    await sendExcelWorkbook(res, workbook, filename);
  }
}

export const reportsController = new ReportsController();
