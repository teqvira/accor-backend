import ExcelJS from 'exceljs';
import { Response } from 'express';

export const REPORT_THEME_COLOR = '1A6B5C';
export const REPORT_THEME_LIGHT = 'EDF6F4';
export const REPORT_ZEBRA_BG = 'F8FAFC';
export const REPORT_BORDER_COLOR = 'E2E8F0';
export const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface ExcelColumnDef<T> {
  header: string;
  key: string;
  width?: number;
  numFmt?: string;
  align?: 'left' | 'center' | 'right';
  accessor: (row: T, index: number) => string | number | boolean | null | undefined;
}

export interface SummaryMetadataRow {
  label: string;
  value: string | number;
}

export interface SummaryKpiRow {
  label: string;
  value: number;
  description?: string;
}

/**
 * Neutralizes Excel formula injection on string values (leading =, +, -, @, tab, CR).
 * Leaves numeric, boolean, and empty values untouched.
 */
export function sanitizeExcelCellValue(
  value: string | number | boolean | null | undefined
): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  const str = String(value);
  if (str.length === 0) return '';
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function thinBorder(): Partial<ExcelJS.Borders> {
  return {
    top: { style: 'thin', color: { argb: `FF${REPORT_BORDER_COLOR}` } },
    left: { style: 'thin', color: { argb: `FF${REPORT_BORDER_COLOR}` } },
    bottom: { style: 'thin', color: { argb: `FF${REPORT_BORDER_COLOR}` } },
    right: { style: 'thin', color: { argb: `FF${REPORT_BORDER_COLOR}` } },
  };
}

export function createReportWorkbook(title: string): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Accor Lubes Admin Panel';
  workbook.created = new Date();
  workbook.modified = new Date();
  workbook.properties.date1904 = false;
  workbook.title = title;
  return workbook;
}

export function addSummarySheet(
  workbook: ExcelJS.Workbook,
  options: {
    sheetName?: string;
    title: string;
    subtitle?: string;
    metadata: SummaryMetadataRow[];
    kpis: SummaryKpiRow[];
    notes?: string[];
  }
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(options.sheetName ?? 'Summary', {
    views: [{ showGridLines: true }],
  });

  sheet.columns = [
    { key: 'colA', width: 32 },
    { key: 'colB', width: 28 },
    { key: 'colC', width: 48 },
  ];

  // Title banner
  sheet.mergeCells('A1:C1');
  const titleCell = sheet.getCell('A1');
  titleCell.value = options.title;
  titleCell.font = { size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: `FF${REPORT_THEME_COLOR}` },
  };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(1).height = 34;

  let currentRow = 2;
  if (options.subtitle) {
    sheet.mergeCells(`A${currentRow}:C${currentRow}`);
    const subCell = sheet.getCell(`A${currentRow}`);
    subCell.value = options.subtitle;
    subCell.font = { size: 10, italic: true, color: { argb: 'FF475569' } };
    subCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: `FF${REPORT_THEME_LIGHT}` },
    };
    subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    sheet.getRow(currentRow).height = 22;
    currentRow++;
  }

  currentRow++;

  // Metadata section
  sheet.mergeCells(`A${currentRow}:C${currentRow}`);
  const metaHeader = sheet.getCell(`A${currentRow}`);
  metaHeader.value = 'REPORT FILTERS & DETAILS';
  metaHeader.font = { size: 11, bold: true, color: { argb: `FF${REPORT_THEME_COLOR}` } };
  metaHeader.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: `FF${REPORT_THEME_LIGHT}` },
  };
  metaHeader.border = thinBorder();
  metaHeader.alignment = { vertical: 'middle', indent: 1 };
  sheet.getRow(currentRow).height = 24;
  currentRow++;

  for (const item of options.metadata) {
    const row = sheet.getRow(currentRow);
    row.getCell(1).value = sanitizeExcelCellValue(item.label);
    row.getCell(1).font = { bold: true, color: { argb: 'FF334155' } };
    row.getCell(1).border = thinBorder();
    row.getCell(1).alignment = { vertical: 'middle', indent: 1 };

    sheet.mergeCells(`B${currentRow}:C${currentRow}`);
    row.getCell(2).value = sanitizeExcelCellValue(item.value);
    row.getCell(2).font = { color: { argb: 'FF0F172A' } };
    row.getCell(2).border = thinBorder();
    row.getCell(2).alignment = { vertical: 'middle', wrapText: true, indent: 1 };
    row.height = 20;
    currentRow++;
  }

  currentRow++;

  // KPI section
  const kpiTitleRow = sheet.getRow(currentRow);
  kpiTitleRow.getCell(1).value = 'KPI METRIC';
  kpiTitleRow.getCell(2).value = 'COUNT';
  kpiTitleRow.getCell(3).value = 'DEFINITION';
  kpiTitleRow.eachCell((cell) => {
    cell.font = { size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: `FF${REPORT_THEME_COLOR}` },
    };
    cell.border = thinBorder();
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  });
  kpiTitleRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
  kpiTitleRow.height = 24;
  currentRow++;

  options.kpis.forEach((kpi, idx) => {
    const row = sheet.getRow(currentRow);
    const bg = idx % 2 === 1 ? REPORT_ZEBRA_BG : 'FFFFFFFF';
    row.getCell(1).value = sanitizeExcelCellValue(kpi.label);
    row.getCell(1).font = { bold: true, color: { argb: 'FF1E293B' } };
    row.getCell(2).value = kpi.value;
    row.getCell(2).numFmt = '#,##0';
    row.getCell(2).font = { bold: true, size: 11, color: { argb: `FF${REPORT_THEME_COLOR}` } };
    row.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
    row.getCell(3).value = sanitizeExcelCellValue(kpi.description ?? '');
    row.getCell(3).font = { size: 10, color: { argb: 'FF475569' } };

    [1, 2, 3].forEach((c) => {
      const cell = row.getCell(c);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: `FF${bg}` },
      };
      cell.border = thinBorder();
      if (c !== 2) {
        cell.alignment = { vertical: 'middle', indent: 1, wrapText: true };
      }
    });
    row.height = 22;
    currentRow++;
  });

  if (options.notes && options.notes.length > 0) {
    currentRow++;
    sheet.mergeCells(`A${currentRow}:C${currentRow}`);
    const noteHeader = sheet.getCell(`A${currentRow}`);
    noteHeader.value = 'NOTES';
    noteHeader.font = { size: 10, bold: true, color: { argb: 'FF475569' } };
    currentRow++;
    for (const note of options.notes) {
      sheet.mergeCells(`A${currentRow}:C${currentRow}`);
      const nCell = sheet.getCell(`A${currentRow}`);
      nCell.value = `• ${note}`;
      nCell.font = { size: 9, italic: true, color: { argb: 'FF64748B' } };
      nCell.alignment = { wrapText: true, vertical: 'middle' };
      sheet.getRow(currentRow).height = 18;
      currentRow++;
    }
  }

  return sheet;
}

export function addDataSheet<T>(
  workbook: ExcelJS.Workbook,
  options: {
    sheetName: string;
    columns: ExcelColumnDef<T>[];
    rows: T[];
    headerColor?: string;
    emptyMessage?: string;
  }
): ExcelJS.Worksheet {
  const safeName = options.sheetName.slice(0, 31);
  const sheet = workbook.addWorksheet(safeName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const headerColor = options.headerColor ?? REPORT_THEME_COLOR;

  sheet.columns = options.columns.map((col) => ({
    header: col.header,
    key: col.key,
    width: col.width ?? Math.min(Math.max(col.header.length + 4, 14), 38),
  }));

  // Style header row
  const headerRow = sheet.getRow(1);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: `FF${headerColor}` },
    };
    cell.border = thinBorder();
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  });

  if (options.rows.length === 0) {
    const emptyRow = sheet.addRow([]);
    const lastCol = Math.max(options.columns.length, 1);
    sheet.mergeCells(2, 1, 2, lastCol);
    const cell = emptyRow.getCell(1);
    cell.value = options.emptyMessage ?? 'No records found matching the selected filters.';
    cell.font = { italic: true, color: { argb: 'FF64748B' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    emptyRow.height = 28;
    return sheet;
  }

  // Track max lengths for subtle auto-fit (capped to avoid huge URL columns)
  const maxLengths = options.columns.map((c) => Math.max(c.header.length + 2, 12));

  options.rows.forEach((item, index) => {
    const rowData: Record<string, string | number> = {};
    options.columns.forEach((col, colIdx) => {
      const val = sanitizeExcelCellValue(col.accessor(item, index));
      rowData[col.key] = val;
      const len = String(val).length + 2;
      if (len > maxLengths[colIdx]) {
        maxLengths[colIdx] = Math.min(len, col.width ? Math.max(col.width, 28) : 42);
      }
    });

    const row = sheet.addRow(rowData);
    row.height = 20;
    const isEven = index % 2 === 1;

    options.columns.forEach((col, colIdx) => {
      const cell = row.getCell(colIdx + 1);
      if (col.numFmt) {
        cell.numFmt = col.numFmt;
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: col.align ?? (typeof rowData[col.key] === 'number' ? 'right' : 'left'),
      };
      if (isEven) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: `FF${REPORT_ZEBRA_BG}` },
        };
      }
      cell.border = thinBorder();
      cell.font = { size: 10, color: { argb: 'FF1E293B' } };
    });
  });

  // Apply refined widths
  options.columns.forEach((col, colIdx) => {
    const excelCol = sheet.getColumn(colIdx + 1);
    excelCol.width = col.width ?? Math.min(Math.max(maxLengths[colIdx], 12), 45);
  });

  // Enable AutoFilter on header row
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: options.columns.length },
  };

  return sheet;
}

export async function sendExcelWorkbook(
  res: Response,
  workbook: ExcelJS.Workbook,
  filename: string
): Promise<void> {
  const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const buffer = await workbook.xlsx.writeBuffer();

  res.setHeader('Content-Type', XLSX_MIME_TYPE);
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.status(200).send(Buffer.from(buffer));
}
