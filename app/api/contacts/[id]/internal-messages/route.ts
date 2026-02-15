import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"
import { internalMessageService } from "@/lib/server/services"

const internalMessageSchema = z.object({
  body: z.string().min(1, "Message body is required").max(10000),
  mentions: z.array(z.string()).max(50).optional(),
})

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessEntity(auth, contact, "contacts:view_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const messages = await internalMessageService.list({
    workspaceId: auth.workspace.id,
    contactId: id,
  })

  return NextResponse.json({ messages })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "contacts", "edit"))) {
    return NextResponse.json({ error: "Missing permission: contacts:edit" }, { status: 403 })
  }

  const { id } = await params
  const contact = await prisma.contact.findFirst({
    where: { id, workspaceId: auth.workspace.id, deletedAt: null },
    select: { id: true, ownerId: true },
  })
  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessEntity(auth, contact, "contacts:edit_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const rawBody = await req.json().catch(() => null)
  
  const parsed = internalMessageSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { body, mentions } = parsed.data

  const message = await internalMessageService.create({
    workspaceId: auth.workspace.id,
    contactId: id,
    authorId: auth.user.id,
    body,
    mentions,
  }, auth.user.name || auth.user.email)

  return NextResponse.json({ message })
}
