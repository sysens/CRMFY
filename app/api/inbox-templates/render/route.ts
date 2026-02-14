import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { renderInboxTemplate } from "@/lib/server/templates"

const renderSchema = z.object({
  templateId: z.string().min(1),
  contactId: z.string().min(1).optional(),
  dealId: z.string().min(1).optional(),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const parsed = renderSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { templateId, contactId, dealId } = parsed.data

  const template = await prisma.inboxTemplate.findFirst({
    where: { id: templateId, workspaceId: auth.workspace.id },
  })
  if (!template) return NextResponse.json({ error: "Template not found" }, { status: 404 })

  const contact = contactId
    ? await prisma.contact.findFirst({ where: { id: contactId, workspaceId: auth.workspace.id } })
    : null
  const deal = dealId
    ? await prisma.deal.findFirst({
        where: { id: dealId, workspaceId: auth.workspace.id },
        include: { stage: true },
      })
    : null

  const rendered = renderInboxTemplate(template.body, {
    contact: contact ? { name: contact.name, email: contact.email, phone: contact.phone } : null,
    deal: deal
      ? {
          title: deal.title,
          valueCents: deal.valueCents,
          status: deal.status,
          leadSource: deal.leadSource,
          stage: deal.stage,
        }
      : null,
  })

  return NextResponse.json({ rendered })
}
