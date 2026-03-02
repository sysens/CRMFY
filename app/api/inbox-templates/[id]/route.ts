import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"

interface RouteParams {
  params: Promise<{ id: string }>
}

interface UpdateTemplateBody {
  name?: string
  body?: string
  shortcut?: string | null
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const { id } = await params

  const template = await prisma.inboxTemplate.findFirst({
    where: { id, workspaceId: auth.workspace.id },
  })

  if (!template) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  return NextResponse.json({ template })
}

export async function PUT(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  const { id } = await params
  const body = (await req.json()) as UpdateTemplateBody

  const existing = await prisma.inboxTemplate.findFirst({
    where: { id, workspaceId: auth.workspace.id },
  })

  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const updateData: { name?: string; body?: string; shortcut?: string | null } = {}

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return NextResponse.json({ error: "name cannot be empty" }, { status: 400 })
    }
    updateData.name = body.name.trim()
  }

  if (body.body !== undefined) {
    if (typeof body.body !== "string" || !body.body.trim()) {
      return NextResponse.json({ error: "body cannot be empty" }, { status: 400 })
    }
    updateData.body = body.body.trim()
  }

  if (body.shortcut !== undefined) {
    const newShortcut = body.shortcut === null ? null : body.shortcut.trim() || null

    if (newShortcut && newShortcut !== existing.shortcut) {
      const duplicate = await prisma.inboxTemplate.findUnique({
        where: { workspaceId_shortcut: { workspaceId: auth.workspace.id, shortcut: newShortcut } },
      })
      if (duplicate) {
        return NextResponse.json({ error: "shortcut already exists" }, { status: 409 })
      }
    }

    updateData.shortcut = newShortcut
  }

  const template = await prisma.inboxTemplate.update({
    where: { id },
    data: updateData,
  })

  return NextResponse.json({ template })
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "delete"))) {
    return NextResponse.json({ error: "Missing permission: inbox:delete" }, { status: 403 })
  }

  const { id } = await params

  const existing = await prisma.inboxTemplate.findFirst({
    where: { id, workspaceId: auth.workspace.id },
  })

  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  await prisma.inboxTemplate.delete({ where: { id } })

  return NextResponse.json({ success: true })
}
