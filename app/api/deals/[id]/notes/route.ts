import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"
import { dealService, noteService } from "@/lib/server/services"
import { createMentionNotifications } from "@/lib/server/mention-notifications"

const createSchema = z.object({
  body: z.string().trim().min(1).max(10000),
})

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "deals", "view"))) {
    return NextResponse.json({ error: "Missing permission: deals:view" }, { status: 403 })
  }

  const { id } = await params
  const deal = await dealService.findById(id, auth.workspace.id)
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessEntity(auth, deal, "deals:view_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const notes = await noteService.list({
    workspaceId: auth.workspace.id,
    dealId: deal.id,
  })

  return NextResponse.json({ notes })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "deals", "edit"))) {
    return NextResponse.json({ error: "Missing permission: deals:edit" }, { status: 403 })
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { id } = await params
  const deal = await dealService.findById(id, auth.workspace.id)
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessEntity(auth, deal, "deals:edit_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const note = await noteService.create({
    workspaceId: auth.workspace.id,
    dealId: deal.id,
    contactId: deal.contactId ?? undefined,
    authorId: auth.user.id,
    body: parsed.data.body,
  })

  await createMentionNotifications({
    authorId: auth.user.id,
    authorName: auth.user.name,
    authorRole: auth.membership.role,
    body: parsed.data.body,
    entityId: deal.id,
    entityTitle: deal.title,
    entityType: "deal",
    workspaceId: auth.workspace.id,
  })

  return NextResponse.json({ note })
}
