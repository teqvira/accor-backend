import { z } from 'zod';
import {
  PRODUCT_STATUSES,
  PRODUCT_TEXT_MAX_LENGTH,
  PRODUCT_TYPES,
} from '../products/products.constants';
import { REPORT_DATE_RANGE_PRESETS } from './reports.date-range';
import {
  PRODUCT_REPORT_DATASETS,
  ProductReportDataset,
} from './products-report.types';

const ymdSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

const emptyToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(
    (val) =>
      val === null ||
      val === undefined ||
      (typeof val === 'string' && val.trim() === '')
        ? undefined
        : val,
    schema
  );

const baseFilterFields = {
  productType: emptyToUndefined(z.enum(PRODUCT_TYPES).optional()),
  status: emptyToUndefined(z.enum(PRODUCT_STATUSES).optional()),
  brand: emptyToUndefined(
    z.string().trim().min(1).max(PRODUCT_TEXT_MAX_LENGTH).optional()
  ),
  range: emptyToUndefined(
    z.enum(REPORT_DATE_RANGE_PRESETS as [string, ...string[]]).optional()
  ).default('all'),
  startDate: emptyToUndefined(ymdSchema.optional()),
  endDate: emptyToUndefined(ymdSchema.optional()),
};

function validateCustomDateRange(
  data: { range?: string; startDate?: string; endDate?: string },
  ctx: z.RefinementCtx
) {
  if (data.range === 'custom' && (!data.startDate || !data.endDate)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['startDate'],
      message: 'Both startDate and endDate are required for custom range',
    });
    return;
  }
  if (data.startDate && data.endDate && data.startDate > data.endDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endDate'],
      message: 'endDate must be on or after startDate',
    });
  }
}

export const productsReportFiltersQuerySchema = z
  .object(baseFilterFields)
  .superRefine(validateCustomDateRange);

const datasetEnum = z.enum(PRODUCT_REPORT_DATASETS);

const datasetsSchema = z.preprocess((val) => {
  if (Array.isArray(val)) {
    return val
      .flatMap((v) => String(v).split(','))
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (typeof val === 'string') {
    return val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}, z.array(datasetEnum).min(1, 'Select at least one dataset to export').transform((arr): ProductReportDataset[] => Array.from(new Set(arr))));

export const productsReportExportQuerySchema = z
  .object({
    ...baseFilterFields,
    datasets: datasetsSchema,
  })
  .superRefine(validateCustomDateRange);
