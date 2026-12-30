import { randomUUID } from "crypto"

import type { InputJsonValue, JsonValue as PrismaJsonValue } from "@prisma/client/runtime/client"
import { prisma } from "../db"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type { DealContext } from "./types"
import type {
  CreatePaymentLinkActionConfig,
  CreatePaymentResourceActionConfig,
} from "./schemas"
import { parseKeyValueText } from "./document-runtime"
import { renderAutomationTemplate, renderDealDetailsTemplate } from "./templates"

export type DealPaymentContext = {
  id: string
  title: string
  valueCents: number
  currency: string
  contact: {
    id: string
    name: string | null
    phone: string | null
    email: string | null
  } | null
}

export type PaymentEventPayload = {
  dealId: string
  paymentId: string
  paymentLinkId?: string
  resourceId?: string
  sourceType: string
  sourceId?: string
  amountCents: number
  currency: string
  provider?: string
}

export function publicPaymentUrl(token: string): string {
  const configuredBaseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || ""
  const normalizedBaseUrl = configuredBaseUrl.endsWith("/") ? configuredBaseUrl.slice(0, -1) : configuredBaseUrl
  return `${normalizedBaseUrl}/api/public/payments/${token}`
}

export async function loadDealPaymentContext(workspaceId: string, deal: DealContext): Promise<DealPaymentContext | null> {
  return prisma.deal.findFirst({
    where: { id: deal.id, workspaceId },
    select: {
      id: true,
      title: true,
      valueCents: true,
      currency: true,
      contact: {
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
        },
      },
    },
  })
}

/** Summa bitimdan olinsa valyuta ham bitimniki: aks holda 5 000 000 UZS havolada 5 000 000 USD bo'lib qoladi. */
export function resolveCurrency(
  config: { amountCents: number; currency?: string },
  details: DealPaymentContext | null
): string {
  const configured = config.currency?.trim().toUpperCase()
  const dealCurrency = details?.currency || "USD"
  if (!configured || configured.length > 8) return dealCurrency
  return resolveAmount(config.amountCents, null) > 0 ? configured : dealCurrency
}

function resolveAmount(configAmount: number, details: DealPaymentContext | null): number {
  if (Number.isInteger(configAmount) && configAmount > 0) return configAmount
  return details?.valueCents && details.valueCents > 0 ? details.valueCents : 0
}

export function parsePaymentProducts(text: string | undefined): JsonValue[] {
  if (!text) return []
  return text
    .split(/\r?\n/)
    .map((rawLine) => rawLine.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .map((line): JsonObject => {
      const separatorIndex = line.indexOf("=")
      if (separatorIndex <= 0) return { name: line, amountCents: 0 }
      const name = line.slice(0, separatorIndex).trim()
      const rawAmount = line.slice(separatorIndex + 1).trim()
      const amountCents = Number.parseInt(rawAmount.replace(/[^\d-]/g, ""), 10)
      return {
        name,
        amountCents: Number.isFinite(amountCents) ? amountCents : 0,
      }
    })
}

export async function createPaymentLinkRecord(input: {
  workspaceId: string
  deal: DealContext
  config: CreatePaymentLinkActionConfig
}) {
  const details = await loadDealPaymentContext(input.workspaceId, input.deal)
  const amountCents = resolveAmount(input.config.amountCents, details)
  const currency = resolveCurrency(input.config, details)
  const title = renderDealDetailsTemplate(input.config.titleTemplate, input.deal, details)

  const dealLinks = await prisma.crmPaymentLink.findMany({
    where: { workspaceId: input.workspaceId, dealId: input.deal.id },
    orderBy: { createdAt: "desc" },
  })
  // Nomi yoki manbasi boshqa havola - boshqa to'lov (masalan, avans): unga tegilmaydi.
  const openLinks = dealLinks.filter(
    (link) =>
      (link.status === "created" || link.status === "opened") &&
      link.sourceType === input.config.sourceType &&
      link.sourceId === (input.config.sourceId || null) &&
      link.title === title
  )
  const reusable = openLinks.find(
    (link) =>
      link.amountCents === amountCents &&
      link.currency === currency &&
      (Boolean(link.publicUrl) || !input.config.createPublicLink) &&
      (!link.expiresAt || link.expiresAt.getTime() > Date.now())
  )
  if (reusable) {
    return { paymentLink: reusable, reused: true, publicUrl: reusable.publicUrl }
  }

  const token = input.config.createPublicLink ? randomUUID() : null
  const publicUrl = token ? publicPaymentUrl(token) : null
  const description = input.config.descriptionTemplate
    ? renderDealDetailsTemplate(input.config.descriptionTemplate, input.deal, details)
    : null
  const expiresAt = input.config.expiresInMinutes
    ? new Date(Date.now() + input.config.expiresInMinutes * 60_000)
    : null
  const productsText = input.config.productsText
    ? renderDealDetailsTemplate(input.config.productsText, input.deal, details)
    : undefined

  // Mahsulot robotlari bitimning eng yangi havolasidagi ro'yxat bilan ishlaydi: ular qo'shgan
  // qatorlar (robot matnidan olinganlaridan farqli, amountCents'siz) yangi havolaga ko'chadi.
  // To'langan havoladagi mahsulotlar ko'chmaydi: ular uchun qayta pul so'ralmasin.
  const latestProducts = dealLinks[0]?.status === "paid" ? null : dealLinks[0]?.productsJson
  const robotProducts = Array.isArray(latestProducts)
    ? latestProducts.filter((item) => item !== null && typeof item === "object" && !("amountCents" in item))
    : []

  const cancelOutdated = prisma.crmPaymentLink.updateMany({
    where: {
      id: { in: openLinks.map((link) => link.id) },
      workspaceId: input.workspaceId,
      status: { in: ["created", "opened"] },
    },
    data: { status: "cancelled" },
  })
  const createLink = prisma.crmPaymentLink.create({
    data: {
      workspaceId: input.workspaceId,
      dealId: input.deal.id,
      contactId: input.deal.contactId ?? undefined,
      title,
      description,
      amountCents,
      currency,
      sourceType: input.config.sourceType,
      sourceId: input.config.sourceId || undefined,
      publicToken: token ?? undefined,
      publicUrl: publicUrl ?? undefined,
      productsJson: [...parsePaymentProducts(productsText), ...robotProducts] as InputJsonValue,
      metadataJson: ({
        autoCreatePaymentLink: input.config.autoCreatePaymentLink,
        via: "automation",
      } satisfies JsonObject) as InputJsonValue,
      expiresAt: expiresAt ?? undefined,
      createdByUserId: input.deal.ownerId ?? undefined,
    },
  })
  const [, paymentLink] = await prisma.$transaction([cancelOutdated, createLink])

  return { paymentLink, reused: false, publicUrl }
}

export async function createPaymentResourceRecord(input: {
  workspaceId: string
  deal: DealContext
  config: CreatePaymentResourceActionConfig
}) {
  const details = await loadDealPaymentContext(input.workspaceId, input.deal)
  const amountCents = resolveAmount(input.config.amountCents, details)
  const currency = resolveCurrency(input.config, details)
  const title = renderDealDetailsTemplate(input.config.titleTemplate, input.deal, details)
  const fields = parseKeyValueText(input.config.sourceFieldsText)

  return prisma.crmPaymentResource.create({
    data: {
      workspaceId: input.workspaceId,
      dealId: input.deal.id,
      contactId: input.deal.contactId ?? undefined,
      resourceType: input.config.resourceType,
      title,
      amountCents,
      currency,
      sourceJson: ({
        ...fields,
        dealId: input.deal.id,
        sourceDealTitle: details?.title ?? "",
      } satisfies JsonObject) as InputJsonValue,
      createdByUserId: input.deal.ownerId ?? undefined,
    },
  })
}

function toSharedJsonValue(value: PrismaJsonValue): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value
  }
  if (Array.isArray(value)) return value.map((item) => toSharedJsonValue(item))

  const output: JsonObject = {}
  for (const [key, nested] of Object.entries(value)) {
    output[key] = nested === undefined ? null : toSharedJsonValue(nested)
  }
  return output
}

export function toJsonObject(value: PrismaJsonValue | null): JsonObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return toSharedJsonValue(value) as JsonObject
}

export function renderPaymentDescription(template: string | undefined, deal: DealContext): string {
  return template ? renderAutomationTemplate(template, deal) : ""
}
