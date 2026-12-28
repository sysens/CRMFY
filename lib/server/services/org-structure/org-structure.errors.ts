/**
 * Tashkiliy tuzilma bo'yicha biznes/validatsiya xatosi (HTTP 400).
 *
 * Ataylab `@/lib/server/responses` dan import qilinmaydi: org-structure servisi ko'p
 * modullar (masalan, avtomatlashtirish) tomonidan import qilinadi va modul yuklanishida
 * boshqa modulga bog'liq bo'lmasligi kerak. API route'lar uni
 * `app/api/org-structure/_errors.ts` orqali 400 javobga aylantiradi.
 */
export class OrgStructureValidationError extends Error {
  readonly statusCode = 400
  readonly code = "BAD_REQUEST"

  constructor(message: string) {
    super(message)
    this.name = "OrgStructureValidationError"
  }
}

export function isOrgStructureValidationError(error: unknown): error is OrgStructureValidationError {
  return error instanceof OrgStructureValidationError
}
