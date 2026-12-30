/**
 * Bitim natijasining yagona ta'rifi (dashboard, analitika, maqsadlar, prognoz
 * va haftalik hisobot bir xil qoidadan foydalanishi uchun):
 *
 * - Yutilgan (won):  status = "won"  YOKI  bosqich turi "won"
 * - Yutqazilgan (lost): status = "lost" YOKI bosqich turi "lost"
 * - Ochiq (open):    yutilgan ham, yutqazilgan ham emas
 *
 * Qaytarilgan obyektlar Prisma `where` ichida `AND: [...]` elementi sifatida
 * ishlatilishi kerak — ular `OR`/`NOT` kalitlarini o'z ichiga oladi va
 * boshqa filtrlar bilan spread qilinganda bir-birini bosib ketmasligi kerak.
 */

import {
  buildClosedStageWhere,
  buildLostStageWhere,
  buildWonStageWhere,
} from "@/lib/server/services/deal/stage-status"

type OutcomeWhereScalar = string | number | boolean | Date | null
type OutcomeWhereValue = OutcomeWhereScalar | OutcomeWhereObject | OutcomeWhereValue[]
export interface OutcomeWhereObject {
  [key: string]: OutcomeWhereValue | undefined
}

export function buildWonDealWhere(): OutcomeWhereObject {
  return {
    OR: [{ status: "won" }, { stage: buildWonStageWhere() }],
  }
}

export function buildLostDealWhere(): OutcomeWhereObject {
  return {
    OR: [{ status: "lost" }, { stage: buildLostStageWhere() }],
  }
}

export function buildOpenDealWhere(): OutcomeWhereObject {
  return {
    NOT: {
      OR: [{ status: { in: ["won", "lost"] } }, { stage: buildClosedStageWhere() }],
    },
  }
}

/** Filial bitimlari: filiali yozilmagan bitim (vazifalardagi kabi) mas'ul xodimning filialiga hisoblanadi. */
export function buildDealBranchWhere(workspaceId: string, branchId: string) {
  return {
    OR: [{ branchId }, { branchId: null, owner: { memberships: { some: { workspaceId, branchId } } } }],
  }
}

/**
 * Valyuta bo'yicha filtr. Eski yozuvlarda turk lirasi "TR" sifatida saqlangan
 * bo'lishi mumkin — ikkalasini ham qamrab olamiz.
 */
export function currencyMatchValues(currency: string): string[] {
  const normalized = currency.trim().toUpperCase()
  if (normalized === "TRY" || normalized === "TR") return ["TRY", "TR"]
  return [normalized]
}

export function buildCurrencyWhere(currency: string): OutcomeWhereObject {
  return { currency: { in: currencyMatchValues(currency) } }
}

export function isSameCurrency(value: string | null | undefined, currency: string): boolean {
  if (!value) return false
  return currencyMatchValues(currency).includes(value.trim().toUpperCase())
}
