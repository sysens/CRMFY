import { NextRequest, NextResponse } from "next/server"

import { getWorkspacePhoneCountry } from "@/lib/server/contacts"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { getIP, rateLimit } from "@/lib/server/rate-limit"
import { logger } from "@/lib/server/logger"
import {
  buildTrustedWebformCorsHeaders,
  getTrustedWebformOrigin,
  getTrustedWebformSubmissionContext,
} from "@/lib/server/webforms/public-origin"

import { enqueueWebformSideEffectsOutbox } from "@/lib/server/outbox-events"
import { calculateLeadPriority } from "@/lib/server/scoring"
import { getWorkspaceDefaultCurrency } from "@/lib/server/services/analytics/workspace-time-zone"
import {
  applyWebformCustomFieldValues,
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
  getWebformSubmissionCookieName,
  validateWebformSubmissionToken,
} from "@/lib/server/webforms/submission-token"
import { getTurnstileConfigError, verifyTurnstileToken } from "@/lib/server/webforms/turnstile"
import {
  WEBFORM_WEBHOOK_MAX_BODY_BYTES,
  normalizeSuccessRedirectUrl,
  readRawBodyWithLimit,
} from "@/lib/server/webforms/webhook-auth"

/** Lead/contact maydonlariga map qilingan yoki xizmat kalitlari — custom field sifatida yozilmaydi. */
const RESERVED_PAYLOAD_KEYS: ReadonlySet<string> = new Set([
  "name",
  "full_name",
  "firstName",
  "email",
  "phone",
  "tel",
  "turnstileToken",
  "_hp_",
])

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

    const rawBody = await readRawBodyWithLimit(req, WEBFORM_WEBHOOK_MAX_BODY_BYTES)
    if (!rawBody.ok) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413, headers: corsHeaders })
    }
    const body = await new Response(new Uint8Array(rawBody.body)).json().catch(() => null)
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid payload" },
        { status: 400, headers: corsHeaders }
      )
    }

    const payload = stripNulCharacters(body as Record<string, string | number | boolean | null | undefined>)
    // Captcha tokeni bir martalik xizmat qiymati — ariza bilan birga saqlanmaydi
    const sanitizedPayload = Object.fromEntries(
      Object.entries(payload).filter(([key, value]) => value !== undefined && key !== "turnstileToken")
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

    const fields = parseWebformFields(webform.fieldsJson)
    const errors: string[] = []

    for (const field of fields) {
      // 0 va false — to'ldirilgan qiymat; faqat probeldan iborat matn esa bo'sh hisoblanadi
      if (field.required && String(payload[field.key] ?? "").trim() === "") {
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
      (typeof payload.name === "string" && payload.name.trim()) ||
      (typeof payload.full_name === "string" && payload.full_name.trim()) ||
      (typeof payload.firstName === "string" && payload.firstName.trim()) ||
      "Webform lid"
    const email = parseWebformEmail(payload.email)
    const phoneCountry = await getWorkspacePhoneCountry(webform.workspaceId)
    const rawPhone =
      typeof payload.phone === "string" ? payload.phone : typeof payload.tel === "string" ? payload.tel : ""
    const phone = parseWebformPhone(rawPhone, phoneCountry)
    if (rawPhone.trim() && !phone) {
      return NextResponse.json({ error: "Invalid phone number" }, { status: 400, headers: corsHeaders })
    }

    // Anonim kirish faqat formada sozlangan maydonlarni custom field sifatida yozishi mumkin.
    // Faqat o'qish — transaction'dan oldin; yozish commit'dan keyin (tx abort bo'lmasligi uchun).
    const customFieldValues = await resolveWebformCustomFieldValues({
      workspaceId: webform.workspaceId,
      payload: sanitizedPayload,
      allowedKeys: new Set(fields.map((field) => field.key)),
      reservedKeys: RESERVED_PAYLOAD_KEYS,
    })

    const leadTarget = await resolveWebformLeadTarget(webform)
    const dealCurrency = leadTarget.createsDeal ? await getWorkspaceDefaultCurrency(webform.workspaceId) : null
    const stageId = leadTarget.createsDeal ? await resolveWebformDealStageId(webform) : webform.stageId

    const result = await runWithUniqueConstraintRetry(
      () => prisma.$transaction(async (tx: TransactionClient) => {
        const leadSource = await ensureLeadSource(webform.workspaceId, "webform", "Webform", tx)
        // Mavjud contact'ning email/phone va to'ldirilgan maydonlari public input bilan o'zgartirilmaydi
        const contactId = await resolveWebformContact(tx, {
          workspaceId: webform.workspaceId,
          name,
          email,
          phone,
          phoneCountry,
          leadSourceId: leadSource.id,
        })

        const priority = calculateLeadPriority({ hasEmail: !!email, hasPhone: !!phone })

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
            title: `Web-form: ${name}`,
            name,
            email,
            phone,
            leadSourceId: leadSource.id,
            status: leadTarget.status,
            ...(defaultOwner ? { ownerId: defaultOwner.userId } : {}),
          },
        })

        const deal = dealCurrency
          ? await tx.deal.create({
              data: {
                workspaceId: webform.workspaceId,
                pipelineId: webform.pipelineId,
                stageId,
                contactId,
                leadId: lead.id,
                title: `Web-form: ${name}`,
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
              dealId,
              payload: sanitizedPayload,
              // Lid oynasi "field_3" kabi kalit o'rniga formadagi nomni ko'rsatadi
              fieldLabels: Object.fromEntries(fields.map((field) => [field.key, field.label])),
              priority,
            },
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
          source: "submit",
          sourceLabel: "Webform",
          emitFeedbackFormSubmitted: true,
        })

        return { contactId, leadId: lead.id, dealId, priority }
      }),
      { webformId: id }
    )

      await applyWebformCustomFieldValues({
        workspaceId: webform.workspaceId,
        webformId: webform.id,
        leadId: result.leadId,
        values: customFieldValues,
      })

      return NextResponse.json(
        {
          success: true,
          contactId: result.contactId,
          leadId: result.leadId,
          dealId: result.dealId,
          successRedirectUrl: normalizeSuccessRedirectUrl(webform.successRedirectUrl) ?? null,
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
