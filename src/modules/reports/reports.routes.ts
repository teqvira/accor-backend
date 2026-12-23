import { Router } from 'express';
import { asyncHandler } from '../../shared/middleware/async-handler';
import { validate } from '../../shared/middleware/validate';
import { AuthRequest } from '../auth/auth.types';
import { adminOnly } from '../auth/guards';
import {
  partnersReportExportQuerySchema,
  partnersReportFilterOptionsQuerySchema,
  partnersReportFiltersQuerySchema,
} from './partners-report.validator';
import { reportsController } from './reports.controller';

const router = Router();

router.get(
  '/partners/kpis',
  ...adminOnly,
  validate(partnersReportFiltersQuerySchema, 'query'),
  asyncHandler<AuthRequest>((req, res) =>
    reportsController.getPartnerKpis(req, res)
  )
);

router.get(
  '/partners/filters',
  ...adminOnly,
  validate(partnersReportFilterOptionsQuerySchema, 'query'),
  asyncHandler<AuthRequest>((req, res) =>
    reportsController.getPartnerFilterOptions(req, res)
  )
);

router.get(
  '/partners/export',
  ...adminOnly,
  validate(partnersReportExportQuerySchema, 'query'),
  asyncHandler<AuthRequest>((req, res) =>
    reportsController.exportPartnerReport(req, res)
  )
);

export default router;
