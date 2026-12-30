import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth, type AuthContext } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { resolveConversationListScope } from "@/lib/server/services/conversation-access"
import { renderInboxTemplate } from "@/lib/server/templates"

const renderSchema = z.object({
  templateId: z.string().min(1),
  contactId: z.string().min(1).optional(),
  dealId: z.string().min(1).optional(),
})

/** Yozuv o'ziniki bo'lmasa ham, ko'ra oladigan suhbatiga ulangan bo'lsa operatorga ochiq (inbox uni baribir ko'rsatadi) */
async function canUseInTemplate(
  auth: AuthContext,
  workspaceId: string,
  entity: { ownerId: string | null },
  permissionAll: "contacts:view_all" | "deals:view_all",
  link: { contactId: string } | { dealId: string }
): Promise<boolean> {
  if (await canAccessEntity(auth, entity, permissionAll)) return true

  const scope = await resolveConversationListScope(auth)
  const conversation = await prisma.conversation.findFirst({
    where: { workspaceId, deletedAt: null, ...link, ...scope.where },
    select: { id: true },
  })
  return conversation !== null
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const parsed = renderSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Maydonlar noto'g'ri to'ldirilgan.", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { templateId, contactId, dealId } = parsed.data

  const template = await prisma.inboxTemplate.findFirst({
    where: { id: templateId, workspaceId: auth.workspace.id },
  })
  if (!template) return NextResponse.json({ error: "Shablon topilmadi. U o'chirilgan bo'lishi mumkin." }, { status: 404 })

  const workspaceId = auth.workspace.id
  const foundContact = contactId
    ? await prisma.contact.findFirst({ where: { id: contactId, workspaceId, deletedAt: null } })
    : null
  const contact =
    foundContact &&
    (await canUseInTemplate(auth, workspaceId, foundContact, "contacts:view_all", { contactId: foundContact.id }))
      ? foundContact
      : null
  const foundDeal = dealId
    ? await prisma.deal.findFirst({
        where: { id: dealId, workspaceId, deletedAt: null },
        include: { stage: true },
      })
    : null
  const deal =
    foundDeal && (await canUseInTemplate(auth, workspaceId, foundDeal, "deals:view_all", { dealId: foundDeal.id }))
      ? foundDeal
      : null

  const rendered = renderInboxTemplate(template.body, {
    contact: contact ? { name: contact.name, email: contact.email, phone: contact.phone } : null,
    deal: deal
      ? {
          title: deal.title,
          valueCents: deal.valueCents,
          currency: deal.currency,
          status: deal.status,
          leadSource: deal.leadSource,
          stage: deal.stage,
        }
      : null,
  })

  return NextResponse.json({ rendered })
}
