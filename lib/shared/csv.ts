export type CsvCellValue = string | number | boolean | null | undefined

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/

export function sanitizeSpreadsheetCell(value: CsvCellValue): string {
  const normalized = value == null ? "" : String(value)
  return FORMULA_PREFIX_RE.test(normalized) ? `'${normalized}` : normalized
}

export function escapeCsvCell(value: CsvCellValue): string {
  const sanitized = sanitizeSpreadsheetCell(value).replace(/"/g, '""')
  return `"${sanitized}"`
}
