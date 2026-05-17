import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"
import type { Prisma } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { findContactByIdentifiers, normalizeEmail, normalizePhone } from "@/lib/server/contacts"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { isAllowedLoadTestWorkspace, isAuthorizedLoadTestRequest } from "@/lib/server/load-test-auth"
import { logger } from "@/lib/server/logger"
import { enqueueWebformSideEffectsOutbox } from "@/lib/server/outbox-events"
import { getIP, rateLimit } from "@/lib/server/rate-limit"
import { calculateLeadPriority } from "@/lib/server/scoring"
import { upsertCustomFieldValues } from "@/lib/server/custom-fields"
import {
  findWebhookIngestionWebform,
  insertAuthorizedLoadTestWebhookSubmission,
} from "@/lib/server/webforms/webhook-ingestion"
import { deriveLeadStatusFromStage } from "@/lib/server/webforms/lead-status"

const webhookValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()])
const webhookPayloadSchema = z.record(webhookValueSchema)

type WebhookPayload = z.infer<typeof webhookPayloadSchema>
type WebhookPayloadCandidate =
  | string
  | number
  | boolean
  | null
  | readonly WebhookPayloadCandidate[]
  | { readonly [key: string]: WebhookPayloadCandidate }

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-CRMFY-Webhook-Id",
  "Access-Control-Max-Age": "86400",
}

type LoadTestPayloadMode = "json" | "header"

interface AuthorizedLoadTestPayload {
  isSpam: boolean
  payloadJson: Prisma.InputJsonObject
}

function loadTestPayloadMode(): LoadTestPayloadMode {
  return process.env.LOAD_TEST_WEBFORM_PAYLOAD_MODE === "header" ? "header" : "json"
}

function asText(payload: WebhookPayload, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = payload[key]
    if (typeof value === "string" && value.trim()) return value.trim()
    if (typeof value === "number" && Number.isFinite(value)) return String(value)
  }
  return null
}

function toPrismaJsonObject(payload: WebhookPayload): Prisma.InputJsonObject {
  const jsonPayload: { [key: string]: Prisma.InputJsonValue | null } = {}

  for (const [key, value] of Object.entries(payload)) {
    jsonPayload[key] = value
  }

  return jsonPayload
}

function deriveName(payload: WebhookPayload): string {
  const directName = asText(payload, ["name", "fullName", "full_name", "fio", "ism", "customerName", "clientName"])
  if (directName) return directName

  const firstName = asText(payload, ["firstName", "first_name", "ism"]) ?? ""
  const lastName = asText(payload, ["lastName", "last_name", "familya"]) ?? ""
  const fullName = [firstName, lastName].filter(Boolean).join(" ").trim()
  return fullName || "Webhook lid"
}

/** Payload'dagi fieldlarni workspace'ning lead custom field definition'lariga key bo'yicha match qiladi */
async function resolveCustomFieldValues(
  workspaceId: string,
  payload: WebhookPayload,
  tx: TransactionClient
): Promise<Array<{ fieldId: string; value: unknown }>> {
  // Standard fieldlarni skip qilamiz — ular allaqachon lead/contact fieldlariga map qilingan
  const STANDARD_KEYS = new Set(["name", "fullName", "full_name", "fio", "ism", "customerName", "clientName",
    "firstName", "first_name", "lastName", "last_name", "familya",
    "email", "e_mail", "mail", "phone", "tel", "telefon", "mobile", "whatsapp", "_hp_"])

  const extraKeys = Object.keys(payload).filter((key) => !STANDARD_KEYS.has(key))
  if (extraKeys.length === 0) return []

  // Workspace'dagi barcha lead custom field definition'larini key bo'yicha yuklaymiz
  const definitions = await tx.customFieldDefinition.findMany({
    where: {
      workspaceId,
      entityType: CustomFieldEntityType.lead,
      deletedAt: null,
      key: { in: extraKeys },
    },
    select: { id: true, key: true },
  })

  if (definitions.length === 0) return []

  const keyToFieldId = new Map(definitions.map((d: { id: string; key: string }) => [d.key, d.id]))

  return extraKeys
    .filter((key) => keyToFieldId.has(key) && payload[key] !== null && payload[key] !== undefined)
    .map((key) => ({ fieldId: keyToFieldId.get(key)!, value: payload[key] }))
}

async function parseWebhookPayload(req: NextRequest): Promise<WebhookPayload | null> {
  const contentType = req.headers.get("content-type")?.toLowerCase() ?? ""

  if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) {
    const formData = await req.formData().catch(() => null)
    if (!formData) return null

    const payload: WebhookPayload = {}
    formData.forEach((value, key) => {
      if (typeof value === "string") payload[key] = value
    })
    return payload
  }

  const rawPayload = await req.json().catch(() => null)
  const parsed = webhookPayloadSchema.safeParse(rawPayload)
  return parsed.success ? parsed.data : null
}

function isWebhookPayloadRecord(
  value: WebhookPayloadCandidate
): value is { readonly [key: string]: WebhookPayloadCandidate } {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function toFlatWebhookPayload(value: WebhookPayloadCandidate): WebhookPayload | null {
  if (!isWebhookPayloadRecord(value)) return null

  const payload: WebhookPayload = {}
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null || typeof entry === "string" || typeof entry === "boolean") {
      payload[key] = entry
    } else if (typeof entry === "number" && Number.isFinite(entry)) {
      payload[key] = entry
    } else {
      return null
    }
  }

  return payload
}

async function parseLoadTestJsonPayload(req: NextRequest): Promise<WebhookPayload | null> {
  const rawPayload = (await req.json().catch(() => null)) as WebhookPayloadCandidate | null
  return rawPayload === null ? null : toFlatWebhookPayload(rawPayload)
}

function parseLoadTestHeaderPayload(req: NextRequest, webformId: string): AuthorizedLoadTestPayload | null {
  const runId = req.headers.get("x-k6-run")?.trim()
  if (!runId) return null

  const eventId = req.headers.get("x-k6-event-id")?.trim()
  const payloadJson: Prisma.InputJsonObject = {
    k6RunId: runId,
    source: "k6_webform",
    transport: "header",
    webformId,
    ...(eventId ? { k6EventId: eventId } : {}),
  }

  return { isSpam: false, payloadJson }
}

async function parseAuthorizedLoadTestPayload(
  req: NextRequest,
  webformId: string
): Promise<AuthorizedLoadTestPayload | null> {
  if (loadTestPayloadMode() === "header") {
    return parseLoadTestHeaderPayload(req, webformId)
  }

  const payload = await parseLoadTestJsonPayload(req)
  if (!payload) return null

  return {
    isSpam: typeof payload["_hp_"] === "string" && payload["_hp_"].trim().length > 0,
    payloadJson: toPrismaJsonObject(payload),
  }
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const ip = getIP(req)
  const authorizedLoadTestRequest = isAuthorizedLoadTestRequest(req.headers)
  if (!authorizedLoadTestRequest) {
    const rate = await rateLimit({
      key: `webform-webhook:${id}:${ip}`,
      limit: 30,
      windowSeconds: 600,
      onError: "deny",
    })

    if (!rate.isAllowed) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: CORS_HEADERS })
    }
  }

  try {
    const webform = await findWebhookIngestionWebform(id, {
      useLoadTestCache: authorizedLoadTestRequest,
    })

    if (!webform) {
      return NextResponse.json({ error: "Webhook not found or disabled" }, { status: 404, headers: CORS_HEADERS })
    }

    if (authorizedLoadTestRequest && !isAllowedLoadTestWorkspace(webform.workspaceId, req.headers)) {
      return NextResponse.json({ error: "Webhook not found or disabled" }, { status: 404, headers: CORS_HEADERS })
    }

    if (authorizedLoadTestRequest) {
      const payload = await parseAuthorizedLoadTestPayload(req, id)
      if (!payload) {
        return NextResponse.json({ error: "Invalid payload. Send flat JSON values." }, { status: 400, headers: CORS_HEADERS })
      }

      if (payload.isSpam) {
        logger.warn({ webformId: id }, "Spam webhook submission detected")
        return NextResponse.json({ success: true }, { status: 200, headers: CORS_HEADERS })
      }

      await insertAuthorizedLoadTestWebhookSubmission({
        webform,
        payloadJson: payload.payloadJson,
      })

      return new NextResponse(null, { status: 202, headers: CORS_HEADERS })
    }

    const payload = await parseWebhookPayload(req)
    if (!payload) {
      return NextResponse.json({ error: "Invalid payload. Send flat JSON or form-data values." }, { status: 400, headers: CORS_HEADERS })
    }

    if (typeof payload["_hp_"] === "string" && payload["_hp_"].trim().length > 0) {
      logger.warn({ webformId: id }, "Spam webhook submission detected")
      return NextResponse.json({ success: true }, { status: 200, headers: CORS_HEADERS })
    }

    // HTML forma redirect support: _redirect field bo'lsa muvaffaqiyatdan keyin u yerga yo'naltiramiz
    const redirectUrl = typeof payload["_redirect"] === "string" && payload["_redirect"].trim()
      ? payload["_redirect"].trim()
      : null

    const name = deriveName(payload)
    const email = normalizeEmail(asText(payload, ["email", "e_mail", "mail"]))
    const phone = normalizePhone(asText(payload, ["phone", "tel", "telefon", "mobile", "whatsapp"]))
    const payloadJson = toPrismaJsonObject(payload)
    const priority = calculateLeadPriority({ hasEmail: Boolean(email), hasPhone: Boolean(phone) })

    const result = await prisma.$transaction(async (tx: TransactionClient) => {
      const leadSource = await ensureLeadSource(webform.workspaceId, "webhook", "Webhook", tx)
      const existing = await findContactByIdentifiers({
        workspaceId: webform.workspaceId,
        email,
        phone,
        db: tx,
      })

      let contactId: string
      if (existing) {
        const updated = await tx.contact.update({
          where: { id: existing.id },
          data: {
            name: existing.name || name,
            email: email ?? existing.email,
            phone: phone ?? existing.phone,
            leadSourceId: existing.leadSourceId ?? leadSource.id,
          },
          select: { id: true },
        })
        contactId = updated.id
      } else {
        const created = await tx.contact.create({
          data: {
            workspaceId: webform.workspaceId,
            name,
            email,
            phone,
            leadSourceId: leadSource.id,
          },
          select: { id: true },
        })
        contactId = created.id
      }

      // Webhook lead uchun ownerId: workspace'ning birinchi admin a'zosi
      const defaultOwner = await tx.workspaceMember.findFirst({
        where: { workspaceId: webform.workspaceId, role: "admin" },
        orderBy: { createdAt: "asc" },
        select: { userId: true },
      })

      const lead = await tx.lead.create({
        data: {
          workspaceId: webform.workspaceId,
          contactId,
          title: `Webhook: ${name}`,
          name,
          email,
          phone,
          leadSourceId: leadSource.id,
          status: deriveLeadStatusFromStage(webform.stage),
          ...(defaultOwner ? { ownerId: defaultOwner.userId } : {}),
        },
        select: { id: true },
      })

      // Payload'dagi qo'shimcha fieldlarni custom field definition'larga map qilamiz
      const customFieldValues = await resolveCustomFieldValues(webform.workspaceId, payload, tx)
      if (customFieldValues.length > 0) {
        try {
          await upsertCustomFieldValues({
            workspaceId: webform.workspaceId,
            entityType: CustomFieldEntityType.lead,
            entityId: lead.id,
            values: customFieldValues,
            db: tx,
          })
        } catch (cfErr) {
          // Custom field xatosi butun webhook'ni to'xtatmasin — faqat log qilamiz
          logger.warn({ err: cfErr, webformId: id, leadId: lead.id }, "Webhook custom field mapping failed")
        }
      }

      const deal = await tx.deal.create({
        data: {
          workspaceId: webform.workspaceId,
          pipelineId: webform.pipelineId,
          stageId: webform.stageId,
          contactId,
          leadId: lead.id,
          title: `Webhook: ${name}`,
          leadSourceId: leadSource.id,
        },
        select: { id: true },
      })

      await tx.webformSubmission.create({
        data: {
          workspaceId: webform.workspaceId,
          webformId: webform.id,
          payloadJson,
        },
      })

      const timelinePayload: Prisma.InputJsonObject = {
        contactId,
        dealId: deal.id,
        payload: payloadJson,
        priority,
        webformId: webform.id,
        webformName: webform.name,
      }

      await tx.timelineEvent.create({
        data: {
          workspaceId: webform.workspaceId,
          entityType: "lead",
          entityId: lead.id,
          type: "webform_webhook_submission",
          payloadJson: timelinePayload,
        },
      })

      await enqueueWebformSideEffectsOutbox(tx, {
        workspaceId: webform.workspaceId,
        webformId: webform.id,
        webformName: webform.name,
        pipelineId: webform.pipelineId,
        stageId: webform.stageId,
        contactId,
        leadId: lead.id,
        dealId: deal.id,
        leadName: name,
        priority,
        source: "webhook",
        sourceLabel: "Webhook",
        emitFeedbackFormSubmitted: false,
      })

      return { contactId, dealId: deal.id, leadId: lead.id, priority }
    })

    return redirectUrl
      ? NextResponse.redirect(redirectUrl, { status: 303, headers: CORS_HEADERS })
      : NextResponse.json(
          {
            success: true,
            contactId: result.contactId,
            dealId: result.dealId,
            leadId: result.leadId,
          },
          { headers: CORS_HEADERS }
        )
  } catch (error) {
    logger.error({ err: error, webformId: id }, "Webform webhook submission error")
    return NextResponse.json({ error: "Submission failed" }, { status: 500, headers: CORS_HEADERS })
  }
}
