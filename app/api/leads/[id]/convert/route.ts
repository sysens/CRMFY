import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { canAccessEntity, hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"

export const dynamic = "force-dynamic"

interface RouteParams {
  id: string
}

const convertLeadSchema = z.object({
  pipelineId: z.string().trim().min(1),
  stageId: z.string().trim().min(1),
})

export const POST = withAuth<RouteParams>(async (req: NextRequest, auth: AuthenticatedContext, params) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "edit"))) {
    return NextResponse.json({ error: "Missing permission: leads:edit" }, { status: 403 })
  }
  if (!(await hasPermissionForAuth(auth, "deals:create"))) {
    return NextResponse.json({ error: "Missing permission: deals:create" }, { status: 403 })
  }

  const body = await req.json().catch(() => null)
  const parsedBody = convertLeadSchema.safeParse(body)
  if (!parsedBody.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsedBody.error.flatten() }, { status: 400 })
  }

  const { id } = params!
  const { pipelineId, stageId } = parsedBody.data
  const workspaceId = auth.workspace.id

  const stage = await prisma.stage.findFirst({
    where: {
      id: stageId,
      pipelineId,
      workspaceId,
      deletedAt: null,
    },
    select: { id: true, pipelineId: true },
  })
  if (!stage) {
    return NextResponse.json({ error: "Stage not found in workspace pipeline" }, { status: 404 })
  }

  const lead = await prisma.lead.findFirst({
    where: { id, workspaceId, deletedAt: null },
    select: {
      id: true,
      title: true,
      name: true,
      phone: true,
      email: true,
      ownerId: true,
      contactId: true,
      leadSourceId: true,
      utmSource: true,
      utmMedium: true,
      utmCampaign: true,
    },
  })
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 })

  if (!(await canAccessEntity(auth, lead, "leads:edit_all"))) {
    return NextResponse.json({ error: "No permission to convert this lead" }, { status: 403 })
  }

  const availableOwnerId = lead.ownerId || auth.user.id
  const ownerMembership = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId: availableOwnerId,
      },
    },
    select: { userId: true },
  })
  const finalOwnerId = ownerMembership ? availableOwnerId : auth.user.id

  const matchBy: { phone?: string; email?: string } = {}
  if (lead.phone) matchBy.phone = lead.phone
  if (lead.email) matchBy.email = lead.email

  try {
    const created = await prisma.$transaction(async (tx: TransactionClient) => {
      let contactId = lead.contactId

      if (!contactId && (matchBy.phone || matchBy.email)) {
        const orFilters: Array<{ phone?: string; email?: string }> = []
        if (matchBy.phone) orFilters.push({ phone: matchBy.phone })
        if (matchBy.email) orFilters.push({ email: matchBy.email })

        const existingContact = await tx.contact.findFirst({
          where: {
            workspaceId,
            OR: orFilters,
          },
          select: { id: true },
        })

        if (existingContact) {
          contactId = existingContact.id
        } else {
          const newContact = await tx.contact.create({
            data: {
              workspaceId,
              name: lead.name || lead.title,
              phone: lead.phone,
              email: lead.email,
              leadSourceId: lead.leadSourceId,
              ownerId: finalOwnerId,
            },
            select: { id: true },
          })
          contactId = newContact.id
        }
      }

      const deal = await tx.deal.create({
        data: {
          workspaceId,
          pipelineId: stage.pipelineId,
          stageId: stage.id,
          contactId,
          leadId: lead.id,
          ownerId: finalOwnerId,
          title: lead.title || `Deal from ${lead.name || "Lead"}`,
          leadSourceId: lead.leadSourceId,
          utmSource: lead.utmSource,
          utmMedium: lead.utmMedium,
          utmCampaign: lead.utmCampaign,
        },
        select: { id: true },
      })

      await tx.task.updateMany({
        where: { leadId: lead.id, workspaceId },
        data: { dealId: deal.id, contactId: contactId || undefined },
      })

      await tx.note.updateMany({
        where: { leadId: lead.id, workspaceId },
        data: { dealId: deal.id, contactId: contactId || undefined },
      })

      await tx.lead.update({
        where: { id: lead.id, workspaceId },
        data: { status: "CONVERTED", contactId, ownerId: finalOwnerId },
      })

      return deal
    })

    return NextResponse.json({ success: true, dealId: created.id })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 400 })
  }
})
