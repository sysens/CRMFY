import type { DealContext } from "./types"

/**
 * Robot matnlaridagi tokenlar uchun oldindan yuklangan qiymatlar.
 * (lib/server/automations/template-vars.ts → loadDealTemplateVars)
 */
export interface AutomationTemplateVars {
  deal?: {
    title?: string | null
    valueCents?: number | null
    currency?: string | null
    stageName?: string | null
  }
  contact?: {
    name?: string | null
    phone?: string | null
    email?: string | null
  }
  owner?: {
    name?: string | null
  }
  lead?: {
    id?: string | null
    name?: string | null
    phone?: string | null
    email?: string | null
    status?: string | null
  }
}

export interface RenderTemplateOptions {
  /** HTML (email) kontekstida foydalanuvchi ma'lumotlarini escape qilish */
  escapeHtml?: boolean
}

const TOKEN_PATTERN = /\{\{\s*(deal|contact|owner|lead)\.([a-zA-Z0-9_]+)\s*\}\}/g

/** Matnda boyitilgan (DB'dan yuklanadigan) tokenlar bormi? */
const ENRICHED_TOKEN_PATTERN =
  /\{\{\s*(?:(?:contact|owner|lead)\.[a-zA-Z0-9_]+|deal\.(?:title|value|valueCents|currency|stage|stageName))\s*\}\}/

export function templateNeedsEnrichment(text: string): boolean {
  return ENRICHED_TOKEN_PATTERN.test(text)
}

function escapeHtml(input: string): string {
  return input.replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char
  )
}

function formatMoney(valueCents: number | null | undefined, currency: string | null | undefined): string {
  if (typeof valueCents !== "number" || !Number.isFinite(valueCents)) return ""
  const amount = (valueCents / 100).toFixed(2).replace(/\.00$/, "")
  return currency ? `${amount} ${currency}` : amount
}

function readDealToken(key: string, deal: DealContext | null, vars: AutomationTemplateVars): string {
  switch (key) {
    case "id":
    case "dealId":
      return deal?.id ?? ""
    case "stageId":
      return deal?.stageId ?? ""
    case "pipelineId":
      return deal?.pipelineId ?? ""
    case "ownerId":
      return deal?.ownerId ?? ""
    case "contactId":
      return deal?.contactId ?? ""
    case "title":
      return vars.deal?.title ?? ""
    case "value":
      return formatMoney(vars.deal?.valueCents, vars.deal?.currency)
    case "valueCents":
      return typeof vars.deal?.valueCents === "number" ? String(vars.deal.valueCents) : ""
    case "currency":
      return vars.deal?.currency ?? ""
    case "stage":
    case "stageName":
      return vars.deal?.stageName ?? ""
    default:
      return ""
  }
}

function readToken(
  entity: string,
  key: string,
  deal: DealContext | null,
  vars: AutomationTemplateVars
): string {
  switch (entity) {
    case "deal":
      return readDealToken(key, deal, vars)
    case "contact":
      if (key === "name" || key === "phone" || key === "email") return vars.contact?.[key] ?? ""
      return key === "id" ? deal?.contactId ?? "" : ""
    case "owner":
      if (key === "name") return vars.owner?.name ?? ""
      return key === "id" ? deal?.ownerId ?? "" : ""
    case "lead":
      if (key === "id" || key === "name" || key === "phone" || key === "email" || key === "status") {
        return vars.lead?.[key] ?? ""
      }
      return ""
    default:
      return ""
  }
}

/**
 * Qo'llab-quvvatlanadigan tokenlar:
 *  {{deal.id}}, {{deal.stageId}}, {{deal.pipelineId}}, {{deal.ownerId}}, {{deal.contactId}},
 *  {{deal.title}}, {{deal.value}}, {{deal.valueCents}}, {{deal.currency}}, {{deal.stage}},
 *  {{contact.name}}, {{contact.phone}}, {{contact.email}}, {{owner.name}},
 *  {{lead.name}}, {{lead.phone}}, {{lead.email}}, {{lead.status}}
 * Boyitilgan tokenlar (contact/owner/deal.title...) `deal.templateVars` yuklangan bo'lsa to'ldiriladi.
 */
export function renderAutomationTemplate(
  template: string,
  deal: DealContext,
  options: RenderTemplateOptions = {}
): string {
  return renderTemplateWithVars(template, deal, deal.templateVars ?? {}, options)
}

export function renderTemplateWithVars(
  template: string,
  deal: DealContext | null,
  vars: AutomationTemplateVars,
  options: RenderTemplateOptions = {}
): string {
  return template.replace(TOKEN_PATTERN, (_token, entity: string, key: string) => {
    const value = readToken(entity, key, deal, vars)
    return options.escapeHtml ? escapeHtml(value) : value
  })
}
