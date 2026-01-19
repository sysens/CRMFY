import { Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { ensureLeadSource, slugifyLeadSource } from "@/lib/server/lead-sources"
import { requireRole } from "@/lib/server/tenant"

const createSchema = z.object({
  name: z.string().trim().min(1),
  slug: z.string().trim().min(1).optional(),
  active: z.boolean().optional(),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const url = new URL(req.url)
  const includeCounts = url.searchParams.get("includeCounts") === "true"
  const activeParam = url.searchParams.get("active")
  const activeFilter = activeParam === null ? undefined : activeParam === "true"

  const sources = await prisma.leadSource.findMany({
    where: { workspaceId: auth.workspace.id, ...(activeFilter === undefined ? {} : { active: activeFilter }) },
    orderBy: { name: "asc" },
    ...(includeCounts ? { include: { _count: { select: { contacts: true, deals: true } } } } : {}),
  })

  return NextResponse.json({ sources })
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    requireRole(auth, Role.manager)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { name, slug, active = true } = parsed.data
  const normalizedSlug = slugifyLeadSource(slug ?? name)

  const source = await ensureLeadSource(auth.workspace.id, normalizedSlug, name)
  if (source.active !== active) {
    const updated = await prisma.leadSource.update({ where: { id: source.id }, data: { active } })
    return NextResponse.json({ source: updated }, { status: 201 })
  }

  return NextResponse.json({ source }, { status: 201 })
}
