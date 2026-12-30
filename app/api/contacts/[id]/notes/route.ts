import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"
import { createMentionNotifications } from "@/lib/server/mention-notifications"
import { noteService } from "@/lib/server/services"

const createSchema = z.object({
  body: z.string().trim().min(1).max(10000),
})

type RouteParams = { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "contacts", "view"))) {
    return NextResponse.json({ error: "Missing permission: contacts:view" }, { status: 403 })
  }

  const { id } = await params
  const contact = await prisma.contact.findFirst({
    where: { id, workspaceId: auth.workspace.id, deletedAt: null },
    select: { id: true, ownerId: true },
  })
  if (!contact) return NextResponse.json({ error: "Kontakt topilmadi" }, { status: 404 })
  if (!(await canAccessEntity(auth, contact, "contacts:view_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const notes = await noteService.list({
    workspaceId: auth.workspace.id,
    contactId: contact.id,
  })

  return NextResponse.json({ notes })
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "contacts", "edit"))) {
    return NextResponse.json({ error: "Missing permission: contacts:edit" }, { status: 403 })
  }

  const { id } = await params
  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Eslatma bo'sh yoki 10000 belgidan uzun", issues: parsed.error.flatten() }, { status: 400 })
  }

  const contact = await prisma.contact.findFirst({
    where: { id, workspaceId: auth.workspace.id, deletedAt: null },
    select: { id: true, ownerId: true, name: true, phone: true, email: true },
  })
  if (!contact) return NextResponse.json({ error: "Kontakt topilmadi" }, { status: 404 })
  if (!(await canAccessEntity(auth, contact, "contacts:edit_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const note = await noteService.create({
    workspaceId: auth.workspace.id,
    contactId: contact.id,
    authorId: auth.user.id,
    body: parsed.data.body,
  })

  await createMentionNotifications({
    auth,
    body: parsed.data.body,
    entity: contact,
    entityTitle: contact.name || contact.phone || contact.email || "Nomsiz",
    entityType: "contact",
    workspaceId: auth.workspace.id,
  })

  return NextResponse.json({ note })
}
