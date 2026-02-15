import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"

const createSchema = z.object({
  body: z.string().trim().min(1),
})

type RouteParams = { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "leads", "view"))) {
    return NextResponse.json({ error: "Missing permission: leads:view" }, { status: 403 })
  }

  const { id } = await params
  const lead = await prisma.lead.findFirst({
    where: { id, workspaceId: auth.workspace.id, deletedAt: null },
  })
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessEntity(auth, lead, "leads:view_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const notes = await prisma.note.findMany({
    where: { leadId: lead.id, workspaceId: auth.workspace.id, deletedAt: null },
    include: { author: true },
    orderBy: { createdAt: "desc" },
  })

  return NextResponse.json({ notes })
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "leads", "edit"))) {
    return NextResponse.json({ error: "Missing permission: leads:edit" }, { status: 403 })
  }

  const { id } = await params
  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const lead = await prisma.lead.findFirst({
    where: { id, workspaceId: auth.workspace.id, deletedAt: null },
  })
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessEntity(auth, lead, "leads:edit_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const note = await prisma.note.create({
    data: {
      workspaceId: auth.workspace.id,
      leadId: lead.id,
      authorId: auth.user.id,
      body: parsed.data.body,
    },
    include: { author: true },
  })

  return NextResponse.json({ note })
}
