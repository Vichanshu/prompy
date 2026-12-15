/**
 * CSV for the audit export. A cell that starts with = + - @ tab or CR would be
 * run as a formula by a spreadsheet, so it is prefixed with an apostrophe.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: unknown): string {
  let text = value == null ? "" : value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvRow = (cells: unknown[]): string => cells.map(csvCell).join(",");

export function toCsv(header: string[], rows: unknown[][]): string {
  return [csvRow(header), ...rows.map(csvRow)].join("\r\n") + "\r\n";
}

export const AUDIT_CSV_HEADER = ["time (UTC)", "actor handle", "actor name", "action", "target type", "target id", "details (cut at 300 characters)"];
