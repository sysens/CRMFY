import type { DealContext } from "./types"
import type { JsonObject } from "@/lib/shared/json"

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
  /** O'zgaruvchi, hisob-kitob va kod robotlari yozgan qiymatlar */
  var?: JsonObject
  /** "Ma'lumot olish" robotlari yozgan qiymatlar */
  runtime?: JsonObject
}

export interface RenderTemplateOptions {
  /** HTML (email) kontekstida foydalanuvchi ma'lumotlarini escape qilish */
  escapeHtml?: boolean
}

// Kalit erkin: o'zgaruvchi nomini foydalanuvchi o'zi yozadi ("chegirma foizi")
const TOKEN_PATTERN = /\{\{\s*(deal|contact|owner|lead|var|runtime)\.([^{}]+?)\s*\}\}/g

/** Robotlar o'zi saqlagan qiymat tokenlari ({{var.*}}, {{runtime.*}}) */
export const STORED_TOKEN_PATTERN = /\{\{\s*(?:var|runtime)\.[^{}]+\}\}/

/** Matnda boyitilgan (DB'dan yuklanadigan) tokenlar bormi? */
const ENRICHED_TOKEN_PATTERN =
  /\{\{\s*(?:(?:contact|owner|lead)\.[a-zA-Z0-9_]+|deal\.(?:title|value|valueCents|currency|stage|stageName))\s*\}\}/

export function templateNeedsEnrichment(text: string): boolean {
  return ENRICHED_TOKEN_PATTERN.test(text)
}

export function escapeHtml(input: string): string {
  return input.replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char
  )
}

/** Matndagi manzil: teg atributi ichidagisi emas, escape qilingan qo'shtirnoq yoki < > belgisida tugaydi. */
const PLAIN_URL_PATTERN = /(?<!["'=])\bhttps?:\/\/(?:(?!&(?:quot|#39|lt|gt);)[^\s<>"'])+/gi

/**
 * Oddiy matndagi satrlar HTML xatda ham alohida ko'rinsin, manzillar bosiladigan bo'lsin (bosilgani shunda
 * kuzatiladi); tayyor HTML shablonga tegilmaydi.
 */
export function textToEmailHtml(html: string): string {
  if (/<(?:br|p|div|table|ul|ol|h[1-6]|body)\b/i.test(html)) return html

  const linked = /<a\b/i.test(html)
    ? html
    : html.replace(PLAIN_URL_PATTERN, (match) => {
        const url = match.replace(/[.,;:!?)]+$/, "")
        return `<a href="${url}">${url}</a>${match.slice(url.length)}`
      })
  return linked.replace(/\r?\n/g, "<br>\n")
}

export function formatMoney(valueCents: number | null | undefined, currency: string | null | undefined): string {
  if (typeof valueCents !== "number" || !Number.isFinite(valueCents)) return ""
  // Oddiy bo'shliq: Intl qo'yadigan U+00A0 SMS'ni qimmatroq kodlashga o'tkazadi
  const amount = (valueCents / 100)
    .toFixed(2)
    .replace(/\.00$/, "")
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ")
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
    case "var":
    case "runtime": {
      const value = (entity === "var" ? vars.var : vars.runtime)?.[key]
      return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : ""
    }
    default:
      return ""
  }
}

/**
 * Qo'llab-quvvatlanadigan tokenlar:
 *  {{deal.id}}, {{deal.stageId}}, {{deal.pipelineId}}, {{deal.ownerId}}, {{deal.contactId}},
 *  {{deal.title}}, {{deal.value}}, {{deal.valueCents}}, {{deal.currency}}, {{deal.stage}},
 *  {{contact.name}}, {{contact.phone}}, {{contact.email}}, {{owner.name}},
 *  {{lead.name}}, {{lead.phone}}, {{lead.email}}, {{lead.status}},
 *  {{var.KALIT}} (o'zgaruvchi, hisob-kitob, kod), {{runtime.MAYDON}} ("ma'lumot olish" robotlari natijasi)
 * Boyitilgan tokenlar (contact/owner/deal.title...) `deal.templateVars` yuklangan bo'lsa to'ldiriladi.
 */
export function renderAutomationTemplate(
  template: string,
  deal: DealContext,
  options: RenderTemplateOptions = {}
): string {
  return renderTemplateWithVars(template, deal, deal.templateVars ?? {}, options)
}

/** To'lov va hujjat robotlari bitim ma'lumotini o'zi yuklaydi; qolgan tokenlar `deal.templateVars`dan olinadi. */
export function renderDealDetailsTemplate(
  template: string,
  deal: DealContext,
  details: {
    title: string
    valueCents: number
    currency: string
    contact: AutomationTemplateVars["contact"] | null
  } | null
): string {
  const vars = deal.templateVars
  return renderTemplateWithVars(template, deal, {
    ...vars,
    deal: details
      ? { ...vars?.deal, title: details.title, valueCents: details.valueCents, currency: details.currency }
      : vars?.deal,
    contact: details?.contact ?? vars?.contact,
  })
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
