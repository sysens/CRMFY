import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { slugifyLeadSource } from "@/lib/server/lead-sources"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { LEAD_SOURCE_COUNTS } from "@/lib/server/services/lead-source/lead-source.repository"
import { validateCsrfToken } from "@/lib/server/csrf"

interface RouteParams {
  params: Promise<{ id: string }>
}

const updateSchema = z.object({
  name: z.string().trim().min(1, "Manba nomini kiriting").optional(),
  slug: z.string().trim().min(1, "Slugda kamida bitta harf yoki raqam bo'lishi kerak").optional(),
  active: z.boolean().optional(),
})

export async function GET(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const includeCounts = new URL(req.url).searchParams.get("includeCounts") === "true"
  const { id } = await params
  const source = await prisma.leadSource.findFirst({
    where: { id, workspaceId: auth.workspace.id, deletedAt: null },
    ...(includeCounts ? { include: { _count: LEAD_SOURCE_COUNTS } } : {}),
  })
  if (!source) return NextResponse.json({ error: "Manba topilmadi" }, { status: 404 })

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
  if (!existing) return NextResponse.json({ error: "Manba topilmadi" }, { status: 404 })

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message, issues: parsed.error.flatten() }, { status: 400 })
  }

  const data: { name?: string; slug?: string; active?: boolean } = {}
  if (parsed.data.name !== undefined) data.name = parsed.data.name
  if (parsed.data.active !== undefined) data.active = parsed.data.active
  if (parsed.data.slug !== undefined) {
    data.slug = slugifyLeadSource(parsed.data.slug)
    if (!data.slug) {
      return NextResponse.json({ error: "Slugda kamida bitta harf yoki raqam bo'lishi kerak" }, { status: 400 })
    }
  }

  try {
    const source = await prisma.leadSource.update({
      where: { id: existing.id, workspaceId: auth.workspace.id, deletedAt: null },
      data,
    })
    return NextResponse.json({ source })
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: `"${data.slug}" slugli manba allaqachon mavjud` }, { status: 409 })
    }
    throw error
  }
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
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
  if (!existing) return NextResponse.json({ error: "Manba topilmadi" }, { status: 404 })

  await prisma.leadSource.update({
    where: { id: existing.id, workspaceId: auth.workspace.id, deletedAt: null },
    data: { deletedAt: new Date(), active: false },
  })
  return NextResponse.json({ success: true })
}
