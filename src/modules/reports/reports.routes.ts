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
import {
  productsReportExportQuerySchema,
  productsReportFiltersQuerySchema,
} from './products-report.validator';
import { qrReportFiltersQuerySchema } from './qr-report.validator';
import { reportsController } from './reports.controller';

const router = Router();

// ── Partner Reports ──────────────────────────────────────────────────────────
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

// ── Product Reports ──────────────────────────────────────────────────────────
router.get(
  '/products/kpis',
  ...adminOnly,
  validate(productsReportFiltersQuerySchema, 'query'),
  asyncHandler<AuthRequest>((req, res) =>
    reportsController.getProductKpis(req, res)
  )
);

router.get(
  '/products/filters',
  ...adminOnly,
  asyncHandler<AuthRequest>((req, res) =>
    reportsController.getProductFilterOptions(req, res)
  )
);

router.get(
  '/products/export',
  ...adminOnly,
  validate(productsReportExportQuerySchema, 'query'),
  asyncHandler<AuthRequest>((req, res) =>
    reportsController.exportProductReport(req, res)
  )
);

// ── QR / Coupon Reports (KPIs only — no Excel export) ────────────────────────
router.get(
  '/qr/kpis',
  ...adminOnly,
  validate(qrReportFiltersQuerySchema, 'query'),
  asyncHandler<AuthRequest>((req, res) =>
    reportsController.getQrKpis(req, res)
  )
);

export default router;
