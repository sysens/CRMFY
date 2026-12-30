import { prisma } from "../db"
import { logger } from "../logger"
import { STORED_TOKEN_PATTERN, templateNeedsEnrichment, type AutomationTemplateVars } from "./templates"
import type { AutomationContext, DealContext } from "./types"
import type { JsonObject, JsonValue } from "@/lib/shared/json"

function jsonContainsEnrichedToken(value: JsonValue | undefined): boolean {
  if (typeof value === "string") return templateNeedsEnrichment(value)
  if (Array.isArray(value)) return value.some((item) => jsonContainsEnrichedToken(item))
  if (value && typeof value === "object") {
    return Object.values(value).some((item) => jsonContainsEnrichedToken(item))
  }
  return false
}

/** Bitim uchun shablon qiymatlarini (kontakt, mas'ul, bitim nomi/summasi) bitta so'rovda yuklaydi. */
export async function loadDealTemplateVars(deal: DealContext): Promise<AutomationTemplateVars> {
  try {
    const row = await prisma.deal.findFirst({
      where: { id: deal.id, workspaceId: deal.workspaceId },
      select: {
        title: true,
        valueCents: true,
        currency: true,
        stage: { select: { name: true } },
        contact: { select: { name: true, phone: true, email: true } },
        owner: { select: { name: true } },
      },
    })
    if (!row) return {}
    return {
      deal: {
        title: row.title,
        valueCents: row.valueCents,
        currency: row.currency,
        stageName: row.stage?.name ?? null,
      },
      contact: row.contact
        ? { name: row.contact.name, phone: row.contact.phone, email: row.contact.email }
        : undefined,
      owner: row.owner ? { name: row.owner.name } : undefined,
    }
  } catch (error) {
    logger.warn({ err: error, dealId: deal.id }, "[automation] template vars load failed")
    return {}
  }
}

/**
 * Agar amallar konfiguratsiyasida boyitilgan tokenlar ({{contact.name}} va h.k.) bo'lsa,
 * kontekstga shablon qiymatlarini bir marta yuklab qo'shadi.
 */
export async function withDealTemplateVars<T extends AutomationContext>(
  configs: JsonValue[],
  context: T
): Promise<T> {
  if (context.deal.templateVars) return context
  if (!configs.some((config) => jsonContainsEnrichedToken(config))) return context
  const templateVars = await loadDealTemplateVars(context.deal)
  return { ...context, deal: { ...context.deal, templateVars } }
}

/**
 * {{var.*}} va {{runtime.*}} tokenlari: robotlar shu bitim uchun saqlagan qiymatlar.
 * Har amaldan oldin chaqiriladi — o'zidan oldingi amal yozgan qiymat ham ko'rinishi kerak.
 */
export async function withStoredTemplateVars<T extends AutomationContext>(
  config: JsonValue,
  context: T
): Promise<T> {
  if (!STORED_TOKEN_PATTERN.test(JSON.stringify(config))) return context
  const { deal } = context
  const [rows, baseVars] = await Promise.all([
    prisma.crmEntityDetails.findMany({
      where: {
        workspaceId: deal.workspaceId,
        entityType: { in: ["automation_variables", "automation_runtime"] },
        entityId: deal.id,
      },
      orderBy: { updatedAt: "asc" },
      select: { entityType: true, valuesJson: true },
    }),
    deal.templateVars ?? loadDealTemplateVars(deal),
  ])
  const merge = (entityType: string) =>
    Object.assign({}, ...rows.filter((row) => row.entityType === entityType).map((row) => row.valuesJson)) as JsonObject
  const templateVars: AutomationTemplateVars = {
    ...baseVars,
    var: merge("automation_variables"),
    runtime: merge("automation_runtime"),
  }
  return { ...context, deal: { ...deal, templateVars } }
}
