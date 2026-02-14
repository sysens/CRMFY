import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { canAccessEntity, hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"

export const dynamic = "force-dynamic"

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "leads", "edit"))) {
    return NextResponse.json({ error: "Missing permission: leads:edit" }, { status: 403 })
  }

  try {
    const { id } = await params
    const body = await req.json()
    const { pipelineId, stageId } = body

    const lead = await prisma.lead.findFirst({
      where: { id, workspaceId: auth.workspace.id },
      include: { leadSource: true }
    })

    if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 })
    if (!(await canAccessEntity(auth, lead, "leads:edit_all"))) {
      return NextResponse.json({ error: "No permission to convert this lead" }, { status: 403 })
    }
    if (!(await hasPermissionForAuth(auth, "deals:create"))) {
      return NextResponse.json({ error: "Missing permission: deals:create" }, { status: 403 })
    }

    // 1. Create or Find Contact
    let contactId = lead.contactId
    if (!contactId && (lead.phone || lead.email)) {
      const existingContact = await prisma.contact.findFirst({
        where: {
          workspaceId: auth.workspace.id,
          OR: [
            lead.phone ? { phone: lead.phone } : {},
            lead.email ? { email: lead.email } : {},
          ].filter(o => Object.keys(o).length > 0)
        }
      })
      
      if (existingContact) {
        contactId = existingContact.id
      } else {
        const newContact = await prisma.contact.create({
          data: {
            workspaceId: auth.workspace.id,
            name: lead.name || lead.title,
            phone: lead.phone,
            email: lead.email,
            leadSourceId: lead.leadSourceId,
            ownerId: lead.ownerId,
          }
        })
        contactId = newContact.id
      }
    }

    // 2. Create Deal
    const deal = await prisma.deal.create({
      data: {
        workspaceId: auth.workspace.id,
        pipelineId,
        stageId,
        contactId,
        leadId: lead.id,
        ownerId: lead.ownerId || auth.user.id,
        title: lead.title || `Deal from ${lead.name || 'Lead'}`,
        leadSourceId: lead.leadSourceId,
        utmSource: lead.utmSource,
        utmMedium: lead.utmMedium,
        utmCampaign: lead.utmCampaign,
      }
    })

    // 3. Move Tasks and Notes to Deal
    await prisma.task.updateMany({
      where: { leadId: lead.id, workspaceId: auth.workspace.id },
      data: { dealId: deal.id, contactId: contactId || undefined }
    })

    await prisma.note.updateMany({
      where: { leadId: lead.id, workspaceId: auth.workspace.id },
      data: { dealId: deal.id, contactId: contactId || undefined }
    })

    // 4. Update Lead Status
    await prisma.lead.update({
      where: { id: lead.id },
      data: { status: "QUALIFIED", contactId }
    })

    return NextResponse.json({ success: true, dealId: deal.id })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Xatolik yuz berdi"
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
