import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { slugifyLeadSource } from "@/lib/server/lead-sources"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { requireRole } from "@/lib/server/tenant"
import { validateCsrfToken } from "@/lib/server/csrf"
import { Role } from "@/lib/shared/workspace-role"

interface RouteParams {
  params: Promise<{ id: string }>
}

const updateSchema = z.object({
  name: z.string().trim().min(1).optional(),
  slug: z.string().trim().min(1).optional(),
  active: z.boolean().optional(),
})

export async function GET(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const includeCounts = new URL(req.url).searchParams.get("includeCounts") === "true"
  const { id } = await params
  const source = await prisma.leadSource.findFirst({
    where: { id, workspaceId: auth.workspace.id, deletedAt: null },
    ...(includeCounts ? { include: { _count: { select: { contacts: true, deals: true } } } } : {}),
  })
  if (!source) return NextResponse.json({ error: "Not found" }, { status: 404 })

  return NextResponse.json({ source })
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const { id } = await params
  const existing = await prisma.leadSource.findFirst({
    where: { id, workspaceId: auth.workspace.id, deletedAt: null },
  })
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const data: { name?: string; slug?: string; active?: boolean } = {}
  if (parsed.data.name !== undefined) data.name = parsed.data.name
  if (parsed.data.active !== undefined) data.active = parsed.data.active
  if (parsed.data.slug !== undefined) data.slug = slugifyLeadSource(parsed.data.slug)

  const source = await prisma.leadSource.update({
    where: { id: existing.id, workspaceId: auth.workspace.id, deletedAt: null },
    data,
  })
  return NextResponse.json({ source })
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const { id } = await params
  const existing = await prisma.leadSource.findFirst({
    where: { id, workspaceId: auth.workspace.id, deletedAt: null },
  })
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  await prisma.leadSource.update({
    where: { id: existing.id, workspaceId: auth.workspace.id, deletedAt: null },
    data: { deletedAt: new Date(), active: false },
  })
  return NextResponse.json({ success: true })
}
