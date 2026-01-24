import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { requireRole } from "@/lib/server/tenant"
import { Role } from "@prisma/client"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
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
    where: { branchId },
    orderBy: { name: "asc" },
  })

  return NextResponse.json({ departments })
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  try {
    const { branchId, name } = await req.json()
    if (!branchId || !name) {
      return NextResponse.json({ error: "Branch ID and name are required" }, { status: 400 })
    }

    const branch = await prisma.branch.findFirst({
      where: { id: branchId, workspaceId: auth.workspace.id },
    })

    if (!branch) {
      return NextResponse.json({ error: "Branch not found" }, { status: 404 })
    }

    const department = await prisma.department.create({
      data: {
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
