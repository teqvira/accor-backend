import { Response } from 'express';
import {
  getOptionalQueryParam,
  getParam,
  getQueryNumber,
} from '../../shared/utils/params';
import { sendSuccess } from '../../shared/utils/response';
import { AuthRequest } from '../auth/auth.types';
import { ApprovalStatus, GarageRole, UserType } from '../auth/user.types';
import {
  ReportDateRangePreset,
  resolveReportDateRange,
} from '../reports/reports.date-range';
import { partnersService } from './partners.service';

export class PartnersAdminController {
  async getStats(_req: AuthRequest, res: Response): Promise<void> {
    const stats = await partnersService.getStats();
    sendSuccess(res, 'Partner stats fetched successfully', { stats });
  }

  async list(req: AuthRequest, res: Response): Promise<void> {
    const isBlockedQuery = getOptionalQueryParam(req.query.isBlocked);
    const rangeParam = getOptionalQueryParam(req.query.range) as
      | ReportDateRangePreset
      | undefined;
    const startParam = getOptionalQueryParam(req.query.startDate);
    const endParam = getOptionalQueryParam(req.query.endDate);
    const dateRange =
      rangeParam || startParam || endParam
        ? resolveReportDateRange(
            rangeParam ?? 'custom',
            startParam,
            endParam
          )
        : null;

    const result = await partnersService.list(
      getQueryNumber(req.query.page, 1),
      getQueryNumber(req.query.limit, 20),
      {
        userType: getOptionalQueryParam(req.query.userType) as
          | UserType
          | undefined,
        garageRole: getOptionalQueryParam(req.query.garageRole) as
          | GarageRole
          | undefined,
        approvalStatus: getOptionalQueryParam(req.query.approvalStatus) as
          | ApprovalStatus
          | undefined,
        status: getOptionalQueryParam(req.query.status) as
          | 'blocked'
          | 'unblocked'
          | undefined,
        isBlocked:
          isBlockedQuery !== undefined ? isBlockedQuery === 'true' : undefined,
        city: getOptionalQueryParam(req.query.city),
        pincode: getOptionalQueryParam(req.query.pincode),
        startDate: dateRange?.startDate ?? null,
        endDate: dateRange?.endDate ?? null,
        search: getOptionalQueryParam(req.query.search),
      }
    );
    sendSuccess(res, 'Partners fetched successfully', result);
  }

  async getById(req: AuthRequest, res: Response): Promise<void> {
    const partner = await partnersService.getById(getParam(req.params.id));
    sendSuccess(res, 'Partner fetched successfully', { partner });
  }

  async create(req: AuthRequest, res: Response): Promise<void> {
    const partner = await partnersService.create(req.body);
    sendSuccess(res, 'Partner created successfully', { partner }, 201);
  }

  async update(req: AuthRequest, res: Response): Promise<void> {
    const partner = await partnersService.update(
      getParam(req.params.id),
      req.body
    );
    sendSuccess(res, 'Partner updated successfully', { partner });
  }

  async approve(req: AuthRequest, res: Response): Promise<void> {
    const partner = await partnersService.approve(getParam(req.params.id));
    sendSuccess(res, 'Partner approved successfully', { partner });
  }

  async reject(req: AuthRequest, res: Response): Promise<void> {
    const partner = await partnersService.reject(
      getParam(req.params.id),
      req.body?.reason
    );
    sendSuccess(res, 'Partner rejected successfully', { partner });
  }

  async block(req: AuthRequest, res: Response): Promise<void> {
    const partner = await partnersService.block(
      getParam(req.params.id),
      req.body?.reason
    );
    sendSuccess(res, 'Partner blocked successfully', {
      partner,
      status: 'blocked',
    });
  }

  async unblock(req: AuthRequest, res: Response): Promise<void> {
    const partner = await partnersService.unblock(getParam(req.params.id));
    sendSuccess(res, 'Partner unblocked successfully', {
      partner,
      status: 'unblocked',
    });
  }

  async createDocumentPresignedUrl(
    req: AuthRequest,
    res: Response
  ): Promise<void> {
    const result = await partnersService.createDocumentPresignedUrl(
      getParam(req.params.id),
      req.body
    );
    sendSuccess(res, 'Presigned upload URL generated successfully', result);
  }

  async updateDocuments(req: AuthRequest, res: Response): Promise<void> {
    const partner = await partnersService.updateDocuments(
      getParam(req.params.id),
      req.body
    );
    sendSuccess(res, 'Partner documents updated successfully', { partner });
  }
}

export const partnersAdminController = new PartnersAdminController();
