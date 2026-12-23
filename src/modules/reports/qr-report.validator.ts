import { z } from 'zod';
import { REPORT_DATE_RANGE_PRESETS } from './reports.date-range';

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

export const qrReportFiltersQuerySchema = z
  .object({
    status: emptyToUndefined(
      z.enum(['active', 'inactive', 'draft', 'generated']).optional()
    ),
    productId: emptyToUndefined(z.string().trim().uuid().optional()),
    range: emptyToUndefined(
      z.enum(REPORT_DATE_RANGE_PRESETS as [string, ...string[]]).optional()
    ).default('all'),
    startDate: emptyToUndefined(ymdSchema.optional()),
    endDate: emptyToUndefined(ymdSchema.optional()),
  })
  .superRefine((data, ctx) => {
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
  });
