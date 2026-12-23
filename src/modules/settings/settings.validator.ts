import { z } from 'zod';

export const updateTdsSettingSchema = z.object({
  tdsPercentage: z.coerce
    .number()
    .finite('TDS percentage must be a valid number')
    .min(0, 'TDS percentage cannot be negative')
    .max(99.99, 'TDS percentage cannot exceed 99.99%')
    .refine(
      (val) => Math.abs(Math.round(val * 100) - val * 100) < 1e-6,
      'TDS percentage supports at most 2 decimal places'
    ),
});
