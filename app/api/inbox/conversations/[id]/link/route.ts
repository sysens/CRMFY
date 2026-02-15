import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { canAccessEntity, hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"

type RouteParams = { params: Promise<{ id: string }> }

const linkSchema = z.object({
  contactId: z.string().optional(),
  dealId: z.string().optional(),
})

export async function POST(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  const { id } = await params
  const parsed = linkSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { contactId, dealId } = parsed.data
  const workspaceId = auth.workspace.id

  const conversation = await prisma.conversation.findFirst({
    where: { id, workspaceId },
    select: { id: true, assignedUserId: true, channelAccount: { select: { userId: true } } },
  })

  if (!conversation) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 })
  }
  const canEditAllConversations = await hasPermissionForAuth(auth, "inbox:edit_all")
  if (!canEditAllConversations) {
    const isAssignedToCurrentUser = conversation.assignedUserId === auth.user.id
    const isOwnUnassigned =
      !conversation.assignedUserId && conversation.channelAccount?.userId === auth.user.id
    if (!isAssignedToCurrentUser && !isOwnUnassigned) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  if (contactId) {
    const contact = await prisma.contact.findFirst({
      where: { id: contactId, workspaceId, deletedAt: null },
      select: { id: true, ownerId: true },
    })
    if (!contact) {
      return NextResponse.json({ error: "Contact not found" }, { status: 404 })
    }
    if (!(await canAccessEntity(auth, contact, "contacts:edit_all"))) {
      return NextResponse.json({ error: "Forbidden: No access to contact" }, { status: 403 })
    }
  }

  if (dealId) {
    const deal = await prisma.deal.findFirst({
      where: { id: dealId, workspaceId, deletedAt: null },
      select: { id: true, ownerId: true },
    })
    if (!deal) {
      return NextResponse.json({ error: "Deal not found" }, { status: 404 })
    }
    if (!(await canAccessEntity(auth, deal, "deals:edit_all"))) {
      return NextResponse.json({ error: "Forbidden: No access to deal" }, { status: 403 })
    }
  }

  const updated = await prisma.conversation.update({
    where: { id },
    data: {
      ...(contactId !== undefined && { contactId }),
      ...(dealId !== undefined && { dealId }),
    },
    include: {
      contact: { select: { id: true, name: true } },
      deal: { select: { id: true, title: true } },
    },
  })

  return NextResponse.json({
    conversation: {
      id: updated.id,
      contact: updated.contact,
      deal: updated.deal,
    },
  })
}
