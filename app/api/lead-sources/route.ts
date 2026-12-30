import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { leadSourceService, slugifyLeadSource } from "@/lib/server/services"
import { validateCsrfToken } from "@/lib/server/csrf"

const createSchema = z.object({
  name: z.string().trim().min(1, "Manba nomini kiriting"),
  slug: z.string().trim().min(1).optional(),
  active: z.boolean().optional(),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })

  const url = new URL(req.url)
  const includeCounts = url.searchParams.get("includeCounts") === "true"
  const activeParam = url.searchParams.get("active")
  const activeFilter = activeParam === null ? undefined : activeParam === "true"

  const sources = await leadSourceService.list({
    workspaceId: auth.workspace.id,
    active: activeFilter,
    includeCounts,
  })

  return NextResponse.json({ sources })
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message, issues: parsed.error.flatten() }, { status: 400 })
  }

  const { name, slug, active = true } = parsed.data
  const normalizedSlug = slugifyLeadSource(slug ?? name)
  if (!normalizedSlug) {
    return NextResponse.json({ error: "Manba nomida kamida bitta harf yoki raqam bo'lishi kerak" }, { status: 400 })
  }

  const source = await leadSourceService.create({ workspaceId: auth.workspace.id, slug: normalizedSlug, name, active })
  if (!source) {
    return NextResponse.json({ error: `"${normalizedSlug}" slugli manba allaqachon mavjud` }, { status: 409 })
  }

  return NextResponse.json({ source }, { status: 201 })
}
