import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"

interface CreateTemplateBody {
  name: string
  body: string
  shortcut?: string
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const templates = await prisma.inboxTemplate.findMany({
    where: { workspaceId: auth.workspace.id },
    orderBy: { name: "asc" },
  })

  return NextResponse.json({ templates })
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "create"))) {
    return NextResponse.json({ error: "Missing permission: inbox:create" }, { status: 403 })
  }

  const body = (await req.json()) as CreateTemplateBody

  if (!body.name || typeof body.name !== "string" || !body.name.trim()) {
    return NextResponse.json({ error: "name is required" }, { status: 400 })
  }

  if (!body.body || typeof body.body !== "string" || !body.body.trim()) {
    return NextResponse.json({ error: "body is required" }, { status: 400 })
  }

  const shortcut = body.shortcut?.trim() || null

  if (shortcut) {
    const existing = await prisma.inboxTemplate.findUnique({
      where: { workspaceId_shortcut: { workspaceId: auth.workspace.id, shortcut } },
    })
    if (existing) {
      return NextResponse.json({ error: "shortcut already exists" }, { status: 409 })
    }
  }

  const template = await prisma.inboxTemplate.create({
    data: {
      workspaceId: auth.workspace.id,
      name: body.name.trim(),
      body: body.body.trim(),
      shortcut,
    },
  })

  return NextResponse.json({ template }, { status: 201 })
}
