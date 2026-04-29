import { randomUUID } from "crypto"

import type { InputJsonValue, JsonValue as PrismaJsonValue } from "@prisma/client/runtime/library"
import { prisma } from "../db"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type { DealContext } from "./types"
import type {
  CreatePaymentLinkActionConfig,
  CreatePaymentResourceActionConfig,
} from "./schemas"
import { parseKeyValueText } from "./document-runtime"
import { renderAutomationTemplate } from "./templates"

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

export function renderPaymentTemplate(template: string, deal: DealContext, details: DealPaymentContext | null): string {
  return template.replace(/\{\{\s*(deal|contact)\.([a-zA-Z0-9_]+)\s*\}\}/g, (_token, namespace: string, key: string) => {
    if (namespace === "contact") {
      if (key === "id") return details?.contact?.id ?? ""
      if (key === "name") return details?.contact?.name ?? ""
      if (key === "phone") return details?.contact?.phone ?? ""
      if (key === "email") return details?.contact?.email ?? ""
      return ""
    }

    if (key === "id" || key === "dealId") return deal.id
    if (key === "stageId") return deal.stageId
    if (key === "pipelineId") return deal.pipelineId
    if (key === "ownerId") return deal.ownerId ?? ""
    if (key === "contactId") return deal.contactId ?? ""
    if (key === "title") return details?.title ?? ""
    if (key === "valueCents") return details ? String(details.valueCents) : ""
    if (key === "currency") return details?.currency ?? ""
    return ""
  })
}

function normalizeCurrency(currency: string | undefined, fallback: string): string {
  const value = currency?.trim().toUpperCase()
  return value && value.length <= 8 ? value : fallback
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
  const existing = await prisma.crmPaymentLink.findFirst({
    where: {
      workspaceId: input.workspaceId,
      dealId: input.deal.id,
      sourceType: input.config.sourceType,
      status: { in: ["created", "opened"] },
    },
    orderBy: { createdAt: "desc" },
  })
  if (existing) {
    return { paymentLink: existing, reused: true, publicUrl: existing.publicUrl }
  }

  const details = await loadDealPaymentContext(input.workspaceId, input.deal)
  const amountCents = resolveAmount(input.config.amountCents, details)
  const currency = normalizeCurrency(input.config.currency, details?.currency ?? "USD")
  const token = input.config.createPublicLink ? randomUUID() : null
  const publicUrl = token ? publicPaymentUrl(token) : null
  const title = renderPaymentTemplate(input.config.titleTemplate, input.deal, details)
  const description = input.config.descriptionTemplate
    ? renderPaymentTemplate(input.config.descriptionTemplate, input.deal, details)
    : null
  const expiresAt = input.config.expiresInMinutes
    ? new Date(Date.now() + input.config.expiresInMinutes * 60_000)
    : null
  const productsText = input.config.productsText
    ? renderPaymentTemplate(input.config.productsText, input.deal, details)
    : undefined

  const paymentLink = await prisma.crmPaymentLink.create({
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
      productsJson: parsePaymentProducts(productsText) as InputJsonValue,
      metadataJson: ({
        autoCreatePaymentLink: input.config.autoCreatePaymentLink,
        via: "automation",
      } satisfies JsonObject) as InputJsonValue,
      expiresAt: expiresAt ?? undefined,
      createdByUserId: input.deal.ownerId ?? undefined,
    },
  })

  return { paymentLink, reused: false, publicUrl }
}

export async function createPaymentResourceRecord(input: {
  workspaceId: string
  deal: DealContext
  config: CreatePaymentResourceActionConfig
}) {
  const details = await loadDealPaymentContext(input.workspaceId, input.deal)
  const amountCents = resolveAmount(input.config.amountCents, details)
  const currency = normalizeCurrency(input.config.currency, details?.currency ?? "USD")
  const title = renderPaymentTemplate(input.config.titleTemplate, input.deal, details)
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
