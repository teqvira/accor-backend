export type ReportDateRangePreset =
  | 'all'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | '6_months'
  | 'this_year'
  | 'custom';

export const REPORT_DATE_RANGE_PRESETS: ReportDateRangePreset[] = [
  'all',
  'this_week',
  'this_month',
  'last_month',
  '6_months',
  'this_year',
  'custom',
];

export interface ResolvedDateRange {
  preset: ReportDateRangePreset;
  startDate: Date | null;
  endDate: Date | null;
  label: string;
  startDateStr: string | null;
  endDateStr: string | null;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Returns year (YYYY), month (1-12), day (1-31), and weekday (0=Sun..6=Sat) in IST. */
function getIstDateParts(date: Date): {
  year: number;
  month: number;
  day: number;
  weekday: number;
} {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth() + 1,
    day: ist.getUTCDate(),
    weekday: ist.getUTCDay(),
  };
}

/** Converts an IST wall-clock date (YYYY, 1-12, 1-31) to UTC Date at start/end of day. */
function istBoundaryToUtc(
  year: number,
  month: number,
  day: number,
  endOfDay = false
): Date {
  const hours = endOfDay ? 23 : 0;
  const minutes = endOfDay ? 59 : 0;
  const seconds = endOfDay ? 59 : 0;
  const ms = endOfDay ? 999 : 0;
  return new Date(
    Date.UTC(year, month - 1, day, hours, minutes, seconds, ms) - IST_OFFSET_MS
  );
}

/** Formats a UTC Date as YYYY-MM-DD in IST. */
export function formatIstDate(date: Date): string {
  const { year, month, day } = getIstDateParts(date);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Formats a UTC Date as readable IST date-time string for Excel reports. */
export function formatIstDateTime(date: Date | string | null | undefined): string {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/** Formats a DATE column or Date object as DD MMM YYYY. */
export function formatDateOnly(date: Date | string | null | undefined): string {
  if (!date) return '';
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function parseYmd(dateStr: string): { year: number; month: number; day: number } {
  const [year, month, day] = dateStr.split('-').map(Number);
  return { year, month, day };
}

/**
 * Resolves a report date-range preset (in IST / Asia/Kolkata) into UTC Date bounds
 * suitable for comparing against UTC-stored PostgreSQL TIMESTAMP columns.
 */
export function resolveReportDateRange(
  preset: ReportDateRangePreset = 'all',
  customStart?: string,
  customEnd?: string,
  now: Date = new Date()
): ResolvedDateRange {
  const today = getIstDateParts(now);

  switch (preset) {
    case 'this_week': {
      // Monday = start of week in India business reporting
      const diffFromMonday = (today.weekday + 6) % 7;
      const startIst = new Date(
        Date.UTC(today.year, today.month - 1, today.day - diffFromMonday)
      );
      const startDate = istBoundaryToUtc(
        startIst.getUTCFullYear(),
        startIst.getUTCMonth() + 1,
        startIst.getUTCDate(),
        false
      );
      const endDate = istBoundaryToUtc(today.year, today.month, today.day, true);
      return {
        preset,
        startDate,
        endDate,
        label: 'This Week',
        startDateStr: formatIstDate(startDate),
        endDateStr: formatIstDate(endDate),
      };
    }

    case 'this_month': {
      const startDate = istBoundaryToUtc(today.year, today.month, 1, false);
      const endDate = istBoundaryToUtc(today.year, today.month, today.day, true);
      return {
        preset,
        startDate,
        endDate,
        label: 'This Month',
        startDateStr: formatIstDate(startDate),
        endDateStr: formatIstDate(endDate),
      };
    }

    case 'last_month': {
      const prevYear = today.month === 1 ? today.year - 1 : today.year;
      const prevMonth = today.month === 1 ? 12 : today.month - 1;
      const lastDayPrevMonth = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
      const startDate = istBoundaryToUtc(prevYear, prevMonth, 1, false);
      const endDate = istBoundaryToUtc(prevYear, prevMonth, lastDayPrevMonth, true);
      return {
        preset,
        startDate,
        endDate,
        label: 'Last Month',
        startDateStr: formatIstDate(startDate),
        endDateStr: formatIstDate(endDate),
      };
    }

    case '6_months': {
      // Last 6 calendar months including current month
      const sixMonthStart = new Date(Date.UTC(today.year, today.month - 6, 1));
      const startDate = istBoundaryToUtc(
        sixMonthStart.getUTCFullYear(),
        sixMonthStart.getUTCMonth() + 1,
        1,
        false
      );
      const endDate = istBoundaryToUtc(today.year, today.month, today.day, true);
      return {
        preset,
        startDate,
        endDate,
        label: 'Last 6 Months',
        startDateStr: formatIstDate(startDate),
        endDateStr: formatIstDate(endDate),
      };
    }

    case 'this_year': {
      const startDate = istBoundaryToUtc(today.year, 1, 1, false);
      const endDate = istBoundaryToUtc(today.year, today.month, today.day, true);
      return {
        preset,
        startDate,
        endDate,
        label: 'This Year',
        startDateStr: formatIstDate(startDate),
        endDateStr: formatIstDate(endDate),
      };
    }

    case 'custom': {
      const startDate = customStart
        ? (() => {
            const p = parseYmd(customStart);
            return istBoundaryToUtc(p.year, p.month, p.day, false);
          })()
        : null;
      const endDate = customEnd
        ? (() => {
            const p = parseYmd(customEnd);
            return istBoundaryToUtc(p.year, p.month, p.day, true);
          })()
        : null;
      return {
        preset,
        startDate,
        endDate,
        label:
          customStart && customEnd
            ? `Custom (${customStart} to ${customEnd})`
            : customStart
              ? `Custom (from ${customStart})`
              : customEnd
                ? `Custom (until ${customEnd})`
                : 'Custom',
        startDateStr: customStart ?? null,
        endDateStr: customEnd ?? null,
      };
    }

    case 'all':
    default:
      return {
        preset: 'all',
        startDate: null,
        endDate: null,
        label: 'All Time',
        startDateStr: null,
        endDateStr: null,
      };
  }
}
