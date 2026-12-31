import type { Prisma } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getWorkspacePhoneCountry } from "@/lib/server/contacts"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { isAllowedLoadTestWorkspace, isAuthorizedLoadTestRequest } from "@/lib/server/load-test-auth"
import { logger } from "@/lib/server/logger"
import { enqueueWebformSideEffectsOutbox } from "@/lib/server/outbox-events"
import { getIP, rateLimit } from "@/lib/server/rate-limit"
import { calculateLeadPriority } from "@/lib/server/scoring"
import { getWorkspaceDefaultCurrency } from "@/lib/server/services/analytics/workspace-time-zone"
import {
  applyWebformCustomFieldValues,
  getConfiguredWebformFieldKeys,
  parseWebformEmail,
  parseWebformFields,
  parseWebformPhone,
  resolveWebformContact,
  resolveWebformCustomFieldValues,
  resolveWebformDealStageId,
  resolveWebformLeadTarget,
  runWithUniqueConstraintRetry,
  stripNulCharacters,
} from "@/lib/server/webforms/lead-intake"
import {
  WEBFORM_WEBHOOK_ID_HEADER,
  WEBFORM_WEBHOOK_MAX_BODY_BYTES,
  decryptWebformWebhookSecret,
  parseWebhookDeliveryId,
  readRawBodyWithLimit,
  resolveSafeWebhookRedirect,
  resolveWebformWebhookAccessMode,
  verifyWebformWebhookRequest,
} from "@/lib/server/webforms/webhook-auth"
import { claimWebhookDelivery, releaseWebhookDelivery } from "@/lib/server/webforms/webhook-idempotency"
import {
  findWebhookIngestionWebform,
  insertAuthorizedLoadTestWebhookSubmission,
} from "@/lib/server/webforms/webhook-ingestion"

const webhookValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()])
const webhookPayloadSchema = z.record(z.string(), webhookValueSchema)

type WebhookPayload = z.infer<typeof webhookPayloadSchema>
type WebhookPayloadCandidate =
  | string
  | number
  | boolean
  | null
  | readonly WebhookPayloadCandidate[]
  | { readonly [key: string]: WebhookPayloadCandidate }

/**
 * CORS: imzolangan (secret) webhook'lar server-to-server — ularga CORS kerak emas va secret
 * hech qachon brauzerga berilmasligi kerak (Authorization/X-CRMFY-Signature header'lari
 * ataylab ruxsat etilmagan). `*` faqat legacy (secret'siz) rejimda saytdan to'g'ridan-to'g'ri
 * `fetch()` qiladigan eski integratsiyalar uchun saqlangan; credentials HECH QACHON ruxsat etilmaydi.
 * Oddiy HTML `<form method="POST">` navigatsiyasi CORS'ga bog'liq emas.
 */
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-CRMFY-Webhook-Id",
  "Access-Control-Max-Age": "86400",
}

const RATE_LIMIT_WINDOW_SECONDS = 600
/** Serverdan keladigan imzolangan oqim bitta IP'dan chiqadi — shuning uchun imzosiz so'rovlardan yuqori. */
const REQUEST_LIMIT = 600
const UNSIGNED_REQUEST_LIMIT = 30

// "ism" bu yerda yo'q: u FIRST_NAME_KEYS orqali familiya bilan birlashtiriladi
const NAME_KEYS = ["name", "fullName", "full_name", "fio", "customerName", "clientName"] as const
const FIRST_NAME_KEYS = ["firstName", "first_name", "ism"] as const
const LAST_NAME_KEYS = ["lastName", "last_name", "familiya", "familya"] as const
const EMAIL_KEYS = ["email", "e_mail", "mail"] as const
const PHONE_KEYS = ["phone", "tel", "telefon", "mobile", "whatsapp"] as const

/** Lead/contact maydonlariga map qilingan yoki xizmat kalitlari — custom field sifatida yozilmaydi. */
const RESERVED_PAYLOAD_KEYS: ReadonlySet<string> = new Set<string>([
  ...NAME_KEYS,
  ...FIRST_NAME_KEYS,
  ...LAST_NAME_KEYS,
  ...EMAIL_KEYS,
  ...PHONE_KEYS,
  "_hp_",
  "_redirect",
])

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
  const directName = asText(payload, NAME_KEYS)
  if (directName) return directName

  const firstName = asText(payload, FIRST_NAME_KEYS) ?? ""
  const lastName = asText(payload, LAST_NAME_KEYS) ?? ""
  const fullName = [firstName, lastName].filter(Boolean).join(" ").trim()
  return fullName || "Webhook lid"
}

/** Payload raw baytlardan parse qilinadi (imzo shu baytlar ustida tekshirilgan). */
async function parseWebhookPayload(rawBody: Buffer, contentTypeHeader: string | null): Promise<WebhookPayload | null> {
  const contentType = contentTypeHeader?.toLowerCase() ?? ""

  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(rawBody.toString("utf8"))
    const payload: WebhookPayload = {}
    params.forEach((value, key) => {
      payload[key] = value
    })
    return payload
  }

  if (contentType.includes("multipart/form-data")) {
    const formData = await new Request("http://webform.local/webhook", {
      method: "POST",
      headers: { "content-type": contentTypeHeader ?? "" },
      body: new Uint8Array(rawBody),
    })
      .formData()
      .catch(() => null)
    if (!formData) return null

    const payload: WebhookPayload = {}
    formData.forEach((value, key) => {
      if (typeof value === "string") payload[key] = value
    })
    return payload
  }

  let rawPayload: unknown = null
  try {
    rawPayload = JSON.parse(rawBody.toString("utf8"))
  } catch {
    return null
  }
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

/** Limit oshgan bo'lsa 429 javobini, aks holda null qaytaradi. */
async function enforceRateLimit(key: string, limit: number): Promise<NextResponse | null> {
  const rate = await rateLimit({ key, limit, windowSeconds: RATE_LIMIT_WINDOW_SECONDS, onError: "deny" })
  if (rate.isAllowed) return null

  return NextResponse.json(
    { error: "Too many requests" },
    { status: 429, headers: { ...CORS_HEADERS, "Retry-After": String(rate.retryAfter || 60) } }
  )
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
    const limited = await enforceRateLimit(`webform-webhook:${id}:${ip}`, REQUEST_LIMIT)
    if (limited) return limited
  }

  // Ishlov berish xato bilan tugasa idempotency kalitini bo'shatamiz (retry qayta ishlanadi).
  let claimedDeliveryId: string | null = null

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

    // Load-test yo'li LOAD_TEST_SECRET bilan alohida autentifikatsiya qilinadi (lid yaratmaydi).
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

    const accessMode = resolveWebformWebhookAccessMode({
      webhookEnabled: webform.webhookEnabled,
      webhookSecret: webform.webhookSecret,
    })

    if (accessMode === "disabled") {
      return NextResponse.json({ error: "Webhook not found or disabled" }, { status: 404, headers: CORS_HEADERS })
    }

    // Imzosiz rejimda har kim lid yarata oladi — spamga qarshi qattiq limit shu yerda
    if (accessMode !== "secret") {
      const limited = await enforceRateLimit(`webform-webhook:unsigned:${id}:${ip}`, UNSIGNED_REQUEST_LIMIT)
      if (limited) return limited
    }

    const rawBodyResult = await readRawBodyWithLimit(req, WEBFORM_WEBHOOK_MAX_BODY_BYTES)
    if (!rawBodyResult.ok) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413, headers: CORS_HEADERS })
    }
    const rawBody = rawBodyResult.body

    const authenticated = accessMode === "secret"
    if (authenticated) {
      const secret = decryptWebformWebhookSecret(webform.webhookSecret)
      const verification = secret
        ? verifyWebformWebhookRequest({ headers: req.headers, rawBody, secret })
        : ({ ok: false, reason: "missing_credentials" } as const)

      if (!verification.ok) {
        logger.warn({ webformId: id, reason: verification.reason }, "Webform webhook rejected: invalid credentials")
        return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401, headers: CORS_HEADERS })
      }
    } else {
      logger.warn(
        { webformId: id, workspaceId: webform.workspaceId },
        "Webform webhook accepted without a secret (legacy mode); generate a webhook secret in settings"
      )
    }

    const parsedPayload = await parseWebhookPayload(rawBody, req.headers.get("content-type"))
    if (!parsedPayload) {
      return NextResponse.json({ error: "Invalid payload. Send flat JSON or form-data values." }, { status: 400, headers: CORS_HEADERS })
    }
    const payload = stripNulCharacters(parsedPayload)

    if (typeof payload["_hp_"] === "string" && payload["_hp_"].trim().length > 0) {
      logger.warn({ webformId: id }, "Spam webhook submission detected")
      return NextResponse.json({ success: true }, { status: 200, headers: CORS_HEADERS })
    }

    const deliveryId = parseWebhookDeliveryId(req.headers.get(WEBFORM_WEBHOOK_ID_HEADER))
    if (deliveryId === undefined) {
      return NextResponse.json({ error: "Invalid X-CRMFY-Webhook-Id header" }, { status: 400, headers: CORS_HEADERS })
    }

    if (deliveryId) {
      const claim = await claimWebhookDelivery(webform.id, deliveryId)
      if (claim === "duplicate") {
        return NextResponse.json({ success: true, duplicate: true }, { status: 200, headers: CORS_HEADERS })
      }
      if (claim === "claimed") {
        claimedDeliveryId = deliveryId
      }
    }

    // `_redirect` faqat sozlangan successRedirectUrl origin'iga ruxsat etiladi (open redirect himoyasi)
    const requestedRedirect = typeof payload["_redirect"] === "string" ? payload["_redirect"].trim() : ""
    const redirectUrl = resolveSafeWebhookRedirect(requestedRedirect, webform.successRedirectUrl)
    if (requestedRedirect && !redirectUrl) {
      logger.warn({ webformId: id }, "Webform webhook ignored _redirect outside the configured success URL")
    }

    const name = deriveName(payload)
    const email = parseWebformEmail(asText(payload, EMAIL_KEYS))
    const phoneCountry = await getWorkspacePhoneCountry(webform.workspaceId)
    const phone = parseWebformPhone(asText(payload, PHONE_KEYS), phoneCountry)
    const payloadJson = toPrismaJsonObject(payload)
    const priority = calculateLeadPriority({ hasEmail: Boolean(email), hasPhone: Boolean(phone) })

    // Imzolangan (ishonchli server) webhook istalgan lead custom field kalitini yozishi mumkin;
    // secret'siz legacy rejimda faqat formada sozlangan maydonlar qabul qilinadi.
    // Faqat o'qish — transaction'dan oldin; yozish commit'dan keyin.
    const customFieldValues = await resolveWebformCustomFieldValues({
      workspaceId: webform.workspaceId,
      payload,
      allowedKeys: authenticated ? null : getConfiguredWebformFieldKeys(webform.fieldsJson),
      reservedKeys: RESERVED_PAYLOAD_KEYS,
    })

    const leadTarget = await resolveWebformLeadTarget(webform)
    const dealCurrency = leadTarget.createsDeal ? await getWorkspaceDefaultCurrency(webform.workspaceId) : null
    const stageId = leadTarget.createsDeal ? await resolveWebformDealStageId(webform) : webform.stageId

    const result = await runWithUniqueConstraintRetry(
      () =>
        prisma.$transaction(async (tx: TransactionClient) => {
          const leadSource = await ensureLeadSource(webform.workspaceId, "webhook", "Webhook", tx)
          const contactId = await resolveWebformContact(tx, {
            workspaceId: webform.workspaceId,
            name,
            email,
            phone,
            phoneCountry,
            leadSourceId: leadSource.id,
          })

          // Markaziy taqsimotda egani navbat tanlaydi, aks holda — workspace'ning birinchi admin a'zosi
          const defaultOwner = leadTarget.distribute
            ? null
            : await tx.workspaceMember.findFirst({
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
              status: leadTarget.status,
              ...(defaultOwner ? { ownerId: defaultOwner.userId } : {}),
            },
            select: { id: true },
          })

          const deal = dealCurrency
            ? await tx.deal.create({
                data: {
                  workspaceId: webform.workspaceId,
                  pipelineId: webform.pipelineId,
                  stageId,
                  contactId,
                  leadId: lead.id,
                  title: `Webhook: ${name}`,
                  currency: dealCurrency,
                  leadSourceId: leadSource.id,
                },
                select: { id: true },
              })
            : null
          const dealId = deal?.id ?? null

          await tx.webformSubmission.create({
            data: {
              workspaceId: webform.workspaceId,
              webformId: webform.id,
              payloadJson,
            },
          })

          const timelinePayload: Prisma.InputJsonObject = {
            contactId,
            dealId,
            payload: payloadJson,
            // Lid oynasi "field_3" kabi kalit o'rniga formadagi nomni ko'rsatadi
            fieldLabels: Object.fromEntries(parseWebformFields(webform.fieldsJson).map((field) => [field.key, field.label])),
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
            stageId,
            contactId,
            leadId: lead.id,
            leadStatus: leadTarget.status,
            dealId,
            leadName: name,
            priority,
            source: "webhook",
            sourceLabel: "Webhook",
            emitFeedbackFormSubmitted: false,
          })

          return { contactId, dealId, leadId: lead.id, priority }
        }),
      { webformId: id }
    )

    // Lid commit bo'ldi — endi idempotency kaliti saqlanib qoladi.
    claimedDeliveryId = null

    await applyWebformCustomFieldValues({
      workspaceId: webform.workspaceId,
      webformId: webform.id,
      leadId: result.leadId,
      values: customFieldValues,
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
    if (claimedDeliveryId) {
      await releaseWebhookDelivery(id, claimedDeliveryId)
    }
    logger.error({ err: error, webformId: id }, "Webform webhook submission error")
    return NextResponse.json({ error: "Submission failed" }, { status: 500, headers: CORS_HEADERS })
  }
}
