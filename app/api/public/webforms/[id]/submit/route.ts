import { StageType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"

import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { findContactByIdentifiers, normalizeEmail, normalizePhone } from "@/lib/server/contacts"
import { getIP, rateLimit } from "@/lib/server/rate-limit"
import { logger } from "@/lib/server/logger"

type WebformField = {
  key: string
  label: string
  type: string
  required?: boolean
}

import { getAppUrlBase } from "@/lib/server/app-url"
import { broadcastRealtime } from "@/lib/server/realtime"
import { calculateLeadPriority } from "@/lib/server/scoring"
import { normalizeLeadStageId } from "@/lib/server/lead-stages"
import { validateWebformSubmissionToken } from "@/lib/server/webforms/submission-token"

function getRequestOrigin(req: NextRequest): string | null {
  const directOrigin = req.headers.get("origin")
  if (directOrigin) return directOrigin

  const referer = req.headers.get("referer")
  if (!referer) return null

  try {
    return new URL(referer).origin
  } catch {
    return null
  }
}

const getAllowedOrigin = (req: NextRequest): { origin: string | null; allowlistConfigured: boolean } => {
  const raw = process.env.WEBFORM_ALLOWED_ORIGINS || process.env.PUBLIC_WEBFORM_ALLOWED_ORIGINS || ""
  const allowed = raw
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean)
  const appUrl = getAppUrlBase()
  const fallback = appUrl ? new URL(appUrl).origin : null
  const origin = getRequestOrigin(req)
  const allowlistConfigured = allowed.length > 0 || !!fallback

  if (!origin) {
    return { origin: null, allowlistConfigured }
  }

  if (allowed.length > 0) {
    if (!allowed.includes(origin)) {
      return { origin: null, allowlistConfigured }
    }
    return { origin, allowlistConfigured }
  }

  if (fallback && origin !== fallback) {
    return { origin: null, allowlistConfigured }
  }

  return { origin, allowlistConfigured }
}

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
  const { origin, allowlistConfigured } = getAllowedOrigin(req)
  if (!origin) {
    return NextResponse.json(
      { error: allowlistConfigured ? "Origin not allowed" : "CORS not configured" },
      { status: allowlistConfigured ? 403 : 500 }
    )
  }
  return new NextResponse(null, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Webform-Submit-Token",
      "Vary": "Origin",
    },
  })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
    const { id } = await params
    const { origin, allowlistConfigured } = getAllowedOrigin(req)
    if (!origin) {
      return NextResponse.json(
        { error: allowlistConfigured ? "Origin not allowed" : "CORS not configured" },
        { status: allowlistConfigured ? 403 : 500 }
      )
    }

    const corsHeaders = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Webform-Submit-Token",
      "Vary": "Origin",
    }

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
    const submissionToken =
      req.headers.get("x-webform-submit-token") ??
      (typeof payload._wfToken === "string" ? payload._wfToken : null)

    if (
      !submissionToken ||
      !validateWebformSubmissionToken({
        token: submissionToken,
        webformId: id,
        origin,
        userAgent: req.headers.get("user-agent"),
      })
    ) {
      return NextResponse.json(
        { error: "Invalid submission token" },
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

    const leadSource = await ensureLeadSource(webform.workspaceId, "webform", "Webform")

    const result = await prisma.$transaction(async (tx) => {
      const existing = await findContactByIdentifiers({ workspaceId: webform.workspaceId, email, phone })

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
          },
        })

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
