import { randomUUID } from "crypto"

import type { InputJsonValue, JsonValue as PrismaJsonValue } from "@prisma/client/runtime/library"
import { prisma } from "../db"
import { sendWorkspaceEmail } from "../workspace-email"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type { DealContext } from "./types"
import type {
  CreateDocumentActionConfig,
  SendDocumentForSignatureActionConfig,
} from "./schemas"

export type DealDocumentContext = {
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

export type DocumentDeliveryResult = {
  method: "none" | "email" | "sms"
  delivered: boolean
  reason?: string
  accountId?: string
}

export function parseKeyValueText(text: string | undefined): JsonObject {
  const values: JsonObject = {}
  if (!text) return values

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const separatorIndex = line.indexOf("=")
    if (separatorIndex <= 0) continue
    const key = line.slice(0, separatorIndex).trim()
    const value = line.slice(separatorIndex + 1).trim()
    if (key.length > 0) values[key] = value
  }

  return values
}

function toSharedJsonValue(value: PrismaJsonValue): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => toSharedJsonValue(item))
  }

  const result: JsonObject = {}
  for (const [key, nested] of Object.entries(value)) {
    result[key] = nested === undefined ? null : toSharedJsonValue(nested)
  }
  return result
}

export function toJsonObject(value: PrismaJsonValue | null): JsonObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return toSharedJsonValue(value) as JsonObject
}

function publicDocumentUrl(token: string): string {
  const configuredBaseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || ""
  const normalizedBaseUrl = configuredBaseUrl.endsWith("/") ? configuredBaseUrl.slice(0, -1) : configuredBaseUrl
  return `${normalizedBaseUrl}/api/public/documents/${token}`
}

async function loadDealDocumentContext(workspaceId: string, deal: DealContext): Promise<DealDocumentContext | null> {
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

export function renderDocumentTemplate(template: string, deal: DealContext, details: DealDocumentContext | null): string {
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

export async function createDocumentRecord(input: {
  workspaceId: string
  deal: DealContext
  config: CreateDocumentActionConfig | SendDocumentForSignatureActionConfig
  status: "created" | "sent_for_signature"
  senderName?: string
}) {
  const details = await loadDealDocumentContext(input.workspaceId, input.deal)
  const title = renderDocumentTemplate(input.config.titleTemplate, input.deal, details)
  const fileNameTemplate = input.config.fileNameTemplate || `${title}.pdf`
  const fileName = renderDocumentTemplate(fileNameTemplate, input.deal, details)
  const token = input.config.createPublicLink ? randomUUID() : null
  const publicUrl = token ? publicDocumentUrl(token) : null
  const fields = parseKeyValueText(input.config.fieldsText)

  const document = await prisma.crmDocument.create({
    data: {
      workspaceId: input.workspaceId,
      templateId: input.config.templateId || undefined,
      dealId: input.deal.id,
      contactId: input.deal.contactId ?? undefined,
      title,
      status: input.status,
      fileName,
      publicToken: token ?? undefined,
      publicUrl: publicUrl ?? undefined,
      senderName: input.senderName,
      createdByUserId: input.deal.ownerId ?? undefined,
      valuesJson: ({
        ...fields,
        templateName: input.config.templateName || "",
        content: renderDocumentTemplate(input.config.contentTemplate || "", input.deal, details),
      } satisfies JsonObject) as InputJsonValue,
      detailsSnapshotJson: details?.contact
        ? (({
            contactName: details.contact.name ?? "",
            contactPhone: details.contact.phone ?? "",
            contactEmail: details.contact.email ?? "",
          } satisfies JsonObject) as InputJsonValue)
        : undefined,
    },
  })

  return { document, details, publicUrl }
}

export async function deliverSignatureLink(input: {
  workspaceId: string
  config: SendDocumentForSignatureActionConfig
  deal: DealContext
  details: DealDocumentContext | null
  publicUrl: string | null
}): Promise<DocumentDeliveryResult> {
  if (!input.publicUrl) return { method: "none", delivered: false, reason: "public_link_disabled" }

  const recipientEmail = input.config.recipientEmail || input.details?.contact?.email || ""
  const recipientPhone = input.config.recipientPhone || input.details?.contact?.phone || ""
  const method = input.config.deliveryMethod ?? "auto"
  const message = `Hujjatni ko‘rish va imzolash: ${input.publicUrl}`
  const subject = renderDocumentTemplate(input.config.titleTemplate, input.deal, input.details)

  if ((method === "auto" || method === "email") && recipientEmail) {
    const result = await sendWorkspaceEmail({
      workspaceId: input.workspaceId,
      to: recipientEmail,
      subject,
      text: message,
      html: `<p>${message}</p>`,
    })
    return result.success
      ? { method: "email", delivered: true, accountId: result.accountId }
      : { method: "email", delivered: false, reason: result.error, accountId: result.accountId }
  }

  if ((method === "auto" || method === "sms") && recipientPhone) {
    try {
      const response = await fetch(`${process.env.HTTPSMS_API_URL || "https://api.httpsms.com"}/v1/messages/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": process.env.HTTPSMS_API_KEY || "",
        },
        body: JSON.stringify({
          from: process.env.HTTPSMS_FROM_NUMBER || "",
          to: recipientPhone,
          content: message,
        }),
      })
      return response.ok
        ? { method: "sms", delivered: true }
        : { method: "sms", delivered: false, reason: `HTTP ${response.status}` }
    } catch (error) {
      return { method: "sms", delivered: false, reason: error instanceof Error ? error.message : "SMS delivery failed" }
    }
  }

  return { method: "none", delivered: false, reason: "recipient_contact_missing" }
}
