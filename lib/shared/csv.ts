export type CsvCellValue = string | number | boolean | null | undefined

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/

export function sanitizeSpreadsheetCell(value: CsvCellValue): string {
  // Manfiy son formula emas: apostrof qo'yilsa Excel uni matn deb oladi va yig'indiga qo'shmaydi
  if (typeof value !== "string") return value == null ? "" : String(value)
  return FORMULA_PREFIX_RE.test(value) ? `'${value}` : value
}

export function escapeCsvCell(value: CsvCellValue): string {
  const sanitized = sanitizeSpreadsheetCell(value).replace(/"/g, '""')
  return `"${sanitized}"`
}
