import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"

const createDepartmentSchema = z.object({
  branchId: z.string().min(1),
  name: z.string().trim().min(1).max(100),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "settings", "view"))) {
    return NextResponse.json({ error: "Missing permission: settings:view" }, { status: 403 })
  }

  const { searchParams } = new URL(req.url)
  const branchId = searchParams.get("branchId")

  if (!branchId) {
    return NextResponse.json({ error: "Branch ID is required" }, { status: 400 })
  }

  const branch = await prisma.branch.findFirst({
    where: { id: branchId, workspaceId: auth.workspace.id },
  })

  if (!branch) {
    return NextResponse.json({ error: "Branch not found" }, { status: 404 })
  }

  const departments = await prisma.department.findMany({
    where: { workspaceId: auth.workspace.id, branchId },
    orderBy: { name: "asc" },
  })

  return NextResponse.json({ departments })
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  try {
    const body = await req.json().catch(() => null)
    const parsed = createDepartmentSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
    }
    const { branchId, name } = parsed.data

    const branch = await prisma.branch.findFirst({
      where: { id: branchId, workspaceId: auth.workspace.id },
    })

    if (!branch) {
      return NextResponse.json({ error: "Branch not found" }, { status: 404 })
    }

    const department = await prisma.department.create({
      data: {
        workspaceId: auth.workspace.id,
        branchId,
        name,
      },
    })

    return NextResponse.json({ department })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create department"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
