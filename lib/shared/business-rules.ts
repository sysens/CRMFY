export function normalizeBusinessName(value: string): string {
  return value.trim().toLocaleLowerCase("uz-UZ").replace(/\s+/g, " ")
}

export function isOperatorRoleName(value: string): boolean {
  return normalizeBusinessName(value) === "operator"
}

export function isSellerRoleName(value: string): boolean {
  const normalized = normalizeBusinessName(value)
  return normalized === "sotuvchi" || normalized === "sales"
}

export function isDocumentRoleName(value: string): boolean {
  const normalized = normalizeBusinessName(value)
  return (
    normalized === "hujjatchi" ||
    normalized === "hujjat mutaxassisi" ||
    normalized === "hujjatlar mutaxassisi" ||
    normalized === "document specialist" ||
    normalized === "documents specialist"
  )
}

export function isManagerRoleName(value: string): boolean {
  const normalized = normalizeBusinessName(value)
  return normalized === "menejer" || normalized === "manager"
}

export function isCallCenterDepartmentName(value: string): boolean {
  const normalized = normalizeBusinessName(value)
  return normalized === "call center" || normalized === "callcenter"
}

export function isSalesDepartmentName(value: string): boolean {
  const normalized = normalizeBusinessName(value)
  return normalized === "sotuv" || normalized === "sotuv bo'limi" || normalized === "sales"
}

export function isDocumentsDepartmentName(value: string): boolean {
  const normalized = normalizeBusinessName(value)
  return (
    normalized === "hujjat" ||
    normalized === "hujjatlar" ||
    normalized === "documents" ||
    normalized === "document"
  )
}
