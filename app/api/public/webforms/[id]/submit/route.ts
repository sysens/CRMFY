import { StageType, TimelineEntityType, CustomFieldEntityType } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"

import { findContactByIdentifiers, normalizeEmail, normalizePhone } from "@/lib/server/contacts"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { emitEvent } from "@/lib/server/events"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { getIP, rateLimit } from "@/lib/server/rate-limit"
import { logger } from "@/lib/server/logger"
import {
  buildTrustedWebformCorsHeaders,
  getTrustedWebformOrigin,
  getTrustedWebformSubmissionContext,
} from "@/lib/server/webforms/public-origin"

type WebformField = {
  key: string
  label: string
  type: string
  required?: boolean
}

import { upsertCustomFieldValues } from "@/lib/server/custom-fields"
import { broadcastRealtime } from "@/lib/server/realtime"
import { calculateLeadPriority } from "@/lib/server/scoring"
import { normalizeLeadStageId } from "@/lib/server/lead-stages"
import {
  getWebformSubmissionCookieName,
  validateWebformSubmissionToken,
} from "@/lib/server/webforms/submission-token"
import { getTurnstileConfigError, verifyTurnstileToken } from "@/lib/server/webforms/turnstile"

function deriveLeadStatusFromStage(
  stage:
    | {
        id: string
        name: string
        stageType: StageType
      }
    | null
    | undefined
): string {
  if (!stage) {
    return "NEW"
  }

  const normalizedStageId = normalizeLeadStageId(stage.id)
  if (normalizedStageId === "NEW" || normalizedStageId === "CONTACTED" || normalizedStageId === "CONVERTED" || normalizedStageId === "JUNK") {
    return normalizedStageId
  }

  const normalizedStageName = stage.name.trim().toLowerCase()
  if (normalizedStageName === "yangi") return "NEW"
  if (normalizedStageName === "bog'lanildi") return "CONTACTED"
  if (normalizedStageName === "bitimga o'tdi") return "CONVERTED"
  if (normalizedStageName === "keraksiz") return "JUNK"
  if (stage.stageType === StageType.won) return "CONVERTED"
  if (stage.stageType === StageType.lost) return "JUNK"

  return "NEW"
}

export async function OPTIONS(req: NextRequest) {
  const trustedOrigin = getTrustedWebformOrigin(req)
  if (!trustedOrigin.appOrigin) {
    return NextResponse.json({ error: "APP_URL must be configured for public webforms" }, { status: 500 })
  }

  if (!trustedOrigin.isTrusted) {
    return NextResponse.json({ error: "Origin not allowed" }, { status: 403 })
  }

  return new NextResponse(null, {
    status: 200,
    headers: buildTrustedWebformCorsHeaders(trustedOrigin.appOrigin),
  })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
    const { id } = await params
    const trustedOrigin = getTrustedWebformSubmissionContext(req, id)
    if (!trustedOrigin.appOrigin) {
      return NextResponse.json({ error: "APP_URL must be configured for public webforms" }, { status: 500 })
    }

    if (!trustedOrigin.isTrusted) {
      return NextResponse.json({ error: "Origin not allowed" }, { status: 403 })
    }

    const corsHeaders = buildTrustedWebformCorsHeaders(trustedOrigin.appOrigin)

    // Rate Limiting: 5 requests per 10 minutes per IP
    const ip = getIP(req)
    const rl = await rateLimit({
      key: `webform:${id}:${ip}`,
      limit: 5,
      windowSeconds: 600,
      onError: "deny",
    })
    if (!rl.isAllowed) {
      return NextResponse.json(
        { error: "Too many requests. Please try again later." },
        { status: 429, headers: corsHeaders }
      )
    }

    try {
    const turnstileConfigError = getTurnstileConfigError()
    if (turnstileConfigError) {
      return NextResponse.json(
        { error: turnstileConfigError },
        { status: 503, headers: corsHeaders }
      )
    }

    const webform = await prisma.webform.findFirst({
      where: { 
        id, 
        enabled: true,
        deletedAt: null,
      },
      include: { pipeline: true, stage: true },
    })

    if (!webform) {
      return NextResponse.json(
        { error: "Webform not found or disabled" },
        { status: 404, headers: corsHeaders }
      )
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid payload" },
        { status: 400, headers: corsHeaders }
      )
    }

    const payload = body as Record<string, string | number | boolean | null | undefined>
    const sanitizedPayload = Object.fromEntries(
      Object.entries(payload).filter(([, value]) => value !== undefined)
    ) as Record<string, string | number | boolean | null>
    const turnstileToken =
      typeof payload.turnstileToken === "string" ? payload.turnstileToken.trim() : ""
    const submissionToken = req.headers.get("x-webform-submit-token")

    const submissionCookie = req.cookies.get(getWebformSubmissionCookieName(id))?.value

    if (
      !submissionCookie ||
      !submissionToken ||
      !(await validateWebformSubmissionToken({
        token: submissionToken,
        webformId: id,
        origin: trustedOrigin.appOrigin,
        userAgent: req.headers.get("user-agent"),
        cookieValue: submissionCookie,
        ipAddress: ip,
      }))
    ) {
      return NextResponse.json(
        { error: "Invalid submission token" },
        { status: 403, headers: corsHeaders }
      )
    }

    const expectedHostname = trustedOrigin.appOrigin
      ? new URL(trustedOrigin.appOrigin).hostname
      : null

    const turnstileResult = await verifyTurnstileToken(turnstileToken, ip, {
      expectedHostname,
      expectedAction: "webform_submit",
      expectedCdata: id,
    })
    if (!turnstileResult.success) {
      return NextResponse.json(
        { error: "Human verification failed", details: turnstileResult.errorCodes },
        { status: 403, headers: corsHeaders }
      )
    }

    // Xavfsizlik: Honeypot maydonini tekshirish (Spam himoyasi)
    if (typeof payload["_hp_"] === "string" && payload["_hp_"].length > 0) {
      logger.warn({ webformId: id }, "Spam submission detected for webform")
      return NextResponse.json(
        { success: true, message: "Submission received" }, // Botni chalg'itish uchun "success" qaytaramiz
        { status: 200, headers: corsHeaders }
      )
    }

    const fields = webform.fieldsJson as WebformField[]
    const errors: string[] = []

    for (const field of fields) {
      if (!payload[field.key] && field.required) {
        errors.push(`${field.label} is required`)
      }
    }

    if (errors.length > 0) {
      return NextResponse.json(
        { error: errors.join(", ") },
        { status: 400, headers: corsHeaders }
      )
    }

    const name =
      (typeof payload.name === "string" && payload.name) ||
      (typeof payload.full_name === "string" && payload.full_name) ||
      (typeof payload.firstName === "string" && payload.firstName) ||
      "Unknown"
    const email = normalizeEmail(typeof payload.email === "string" ? payload.email : null)
    const phone = normalizePhone(
      typeof payload.phone === "string"
        ? payload.phone
        : typeof payload.tel === "string"
          ? payload.tel
          : null
    )

    const result = await prisma.$transaction(async (tx: TransactionClient) => {
      const leadSource = await ensureLeadSource(webform.workspaceId, "webform", "Webform", tx)
      const existing = await findContactByIdentifiers({
        workspaceId: webform.workspaceId,
        email,
        phone,
        db: tx,
      })

      let contactId: string
      if (existing) {
        await tx.contact.update({
          where: { id: existing.id },
            data: {
              name: existing.name || name,
              email: email ?? existing.email,
              phone: phone ?? existing.phone,
              leadSourceId: existing.leadSourceId ?? leadSource.id,
            },
        })
        contactId = existing.id
      } else {
        const created = await tx.contact.create({
            data: {
              workspaceId: webform.workspaceId,
              name,
              email,
              phone,
              leadSourceId: leadSource.id,
            },
        })
        contactId = created.id
      }

        const priority = calculateLeadPriority({ hasEmail: !!email, hasPhone: !!phone })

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
            title: `Web-form: ${name}`,
            name,
            email,
            phone,
            leadSourceId: leadSource.id,
            status: deriveLeadStatusFromStage(webform.stage),
            ...(defaultOwner ? { ownerId: defaultOwner.userId } : {}),
          },
        })

        // Payload'dagi qo'shimcha fieldlarni custom field definition'larga map qilamiz
        const STANDARD_KEYS = new Set(["name", "full_name", "firstName", "email", "phone", "tel",
          "message", "turnstileToken", "_hp_"])
        const extraKeys = Object.keys(sanitizedPayload).filter((k) => !STANDARD_KEYS.has(k))
        if (extraKeys.length > 0) {
          const cfDefs = await tx.customFieldDefinition.findMany({
            where: {
              workspaceId: webform.workspaceId,
              entityType: CustomFieldEntityType.lead,
              deletedAt: null,
              key: { in: extraKeys },
            },
            select: { id: true, key: true },
          })
          const cfValues = cfDefs
            .filter((d: { id: string; key: string }) => sanitizedPayload[d.key] !== null && sanitizedPayload[d.key] !== undefined)
            .map((d: { id: string; key: string }) => ({ fieldId: d.id, value: sanitizedPayload[d.key] }))
          if (cfValues.length > 0) {
            try {
              await upsertCustomFieldValues({
                workspaceId: webform.workspaceId,
                entityType: CustomFieldEntityType.lead,
                entityId: lead.id,
                values: cfValues,
                db: tx,
              })
            } catch (cfErr) {
              logger.warn({ err: cfErr, webformId: id, leadId: lead.id }, "Submit custom field mapping failed")
            }
          }
        }

        const deal = await tx.deal.create({
          data: {
            workspaceId: webform.workspaceId,
            pipelineId: webform.pipelineId,
            stageId: webform.stageId,
            contactId,
            leadId: lead.id,
            title: `Web-form: ${name}`,
            leadSourceId: leadSource.id,
          },
        })

        await tx.webformSubmission.create({
          data: {
            workspaceId: webform.workspaceId,
            webformId: webform.id,
            payloadJson: sanitizedPayload,
          },
        })

        await tx.timelineEvent.create({
          data: {
            workspaceId: webform.workspaceId,
            entityType: "lead",
            entityId: lead.id,
            type: "webform_submission",
            payloadJson: {
              webformId: webform.id,
              webformName: webform.name,
              contactId,
              dealId: deal.id,
              payload: sanitizedPayload,
              priority,
            },
          },
        })

        return { contactId, leadId: lead.id, dealId: deal.id, priority }
      })

      broadcastRealtime(webform.workspaceId, {
        type: "lead.created",
        payload: {
          leadId: result.leadId,
          name,
          source: "Webform",
          priority: result.priority,
        },
      })

      broadcastRealtime(webform.workspaceId, {
        type: "deal.created",
        payload: {
          dealId: result.dealId,
          title: `Web-form: ${name}`,
          stageId: webform.stageId,
          pipelineId: webform.pipelineId,
        },
      })

      await emitEvent({
        name: "deal.created",
        workspaceId: webform.workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: result.dealId,
        payload: {
          pipelineId: webform.pipelineId,
          stageId: webform.stageId,
          contactId: result.contactId,
          leadId: result.leadId,
          source: "webform",
          webformId: webform.id,
          webformName: webform.name,
        },
      })

      await emitEvent({
        name: "feedback_form.submitted",
        workspaceId: webform.workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: result.dealId,
        payload: {
          webformId: webform.id,
          webformName: webform.name,
          contactId: result.contactId,
          leadId: result.leadId,
          dealId: result.dealId,
          pipelineId: webform.pipelineId,
          stageId: webform.stageId,
          priority: result.priority,
        },
      })

      return NextResponse.json(
        {
          success: true,
          contactId: result.contactId,
          leadId: result.leadId,
          dealId: result.dealId,
        },
        { headers: corsHeaders }
      )

  } catch (error) {
    logger.error({ err: error, webformId: id }, "Webform submission error")
    return NextResponse.json(
      { error: "Submission failed. Please try again." },
      { status: 500, headers: corsHeaders }
    )
  }
}
