import { z } from 'zod';
import { REPORT_DATE_RANGE_PRESETS } from './reports.date-range';
import {
  PARTNER_REPORT_DATASETS,
  PartnerReportDataset,
} from './partners-report.types';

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
  city: emptyToUndefined(z.string().trim().min(1).max(100).optional()),
  pincode: emptyToUndefined(
    z
      .string()
      .trim()
      .regex(/^[1-9][0-9]{5}$/, 'Pincode must be a valid 6-digit Indian pincode')
      .optional()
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
  if (data.range === 'custom') {
    if (!data.startDate || !data.endDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startDate'],
        message: 'Both startDate and endDate are required for custom range',
      });
      return;
    }
  }
  if (data.startDate && data.endDate && data.startDate > data.endDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endDate'],
      message: 'endDate must be on or after startDate',
    });
  }
}

export const partnersReportFiltersQuerySchema = z
  .object(baseFilterFields)
  .superRefine(validateCustomDateRange);

export const partnersReportFilterOptionsQuerySchema = z.object({
  city: emptyToUndefined(z.string().trim().min(1).max(100).optional()),
});

const datasetEnum = z.enum(PARTNER_REPORT_DATASETS);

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
}, z.array(datasetEnum).min(1, 'Select at least one dataset to export').transform((arr): PartnerReportDataset[] => Array.from(new Set(arr))));

export const partnersReportExportQuerySchema = z
  .object({
    ...baseFilterFields,
    datasets: datasetsSchema,
  })
  .superRefine(validateCustomDateRange);
