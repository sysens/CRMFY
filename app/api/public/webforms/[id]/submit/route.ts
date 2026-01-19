import { NextRequest, NextResponse } from "next/server"

import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { findContactByIdentifiers, normalizeEmail, normalizePhone } from "@/lib/server/contacts"
import { getIP, rateLimit } from "@/lib/server/rate-limit"

type WebformField = {
  key: string
  label: string
  type: string
  required?: boolean
}

import { broadcastRealtime } from "@/lib/server/realtime"
import { calculateLeadPriority } from "@/lib/server/scoring"

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
    const { id } = await params

    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    }

    // Rate Limiting: 5 requests per 10 minutes per IP
    const ip = getIP(req)
    const rl = await rateLimit({ key: `webform:${id}:${ip}`, limit: 5, windowSeconds: 600 })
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

    // Xavfsizlik: Honeypot maydonini tekshirish (Spam himoyasi)
    if (body["_hp_"] && body["_hp_"].length > 0) {
      console.warn(`Spam submission detected for webform ${id}`)
      return NextResponse.json(
        { success: true, message: "Submission received" }, // Botni chalg'itish uchun "success" qaytaramiz
        { status: 200, headers: corsHeaders }
      )
    }

    const fields = webform.fieldsJson as WebformField[]
    const errors: string[] = []

    for (const field of fields) {
      if (field.required && !body[field.key]) {
        errors.push(`${field.label} is required`)
      }
    }

    if (errors.length > 0) {
      return NextResponse.json(
        { error: errors.join(", ") },
        { status: 400, headers: corsHeaders }
      )
    }

    const name = (body as Record<string, string>)["name"] || (body as Record<string, string>)["full_name"] || (body as Record<string, string>)["firstName"] || "Unknown"
    const email = normalizeEmail((body as Record<string, string>)["email"] ?? null)
    const phone = normalizePhone((body as Record<string, string>)["phone"] ?? (body as Record<string, string>)["tel"] ?? null)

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

        const submissionText = JSON.stringify(body)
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
            status: "NEW",
          },
        })

        await tx.webformSubmission.create({
          data: {
            workspaceId: webform.workspaceId,
            webformId: webform.id,
            payloadJson: body,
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
              payload: body,
              priority,
            },
          },
        })

        return { contactId, leadId: lead.id, priority }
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

      return NextResponse.json(
        {
          success: true,
          contactId: result.contactId,
          leadId: result.leadId,
        },
        { headers: corsHeaders }
      )

  } catch (error) {
    console.error("Webform submission error:", error)
    return NextResponse.json(
      { error: "Submission failed. Please try again." },
      { status: 500, headers: corsHeaders }
    )
  }
}
