import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
  }

  try {
    const { id } = await params
    const { name } = await req.json()
    
    const department = await prisma.department.findFirst({
      where: { id, branch: { workspaceId: auth.workspace.id } },
    })

    if (!department) {
      return NextResponse.json({ error: "Department not found" }, { status: 404 })
    }

    const updated = await prisma.department.update({
      where: { id },
      data: { name },
    })

    return NextResponse.json({ department: updated })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update department"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
  }

  try {
    const { id } = await params
    const department = await prisma.department.findFirst({
      where: { id, branch: { workspaceId: auth.workspace.id } },
    })

    if (!department) {
      return NextResponse.json({ error: "Department not found" }, { status: 404 })
    }

    await prisma.department.delete({
      where: { id },
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete department"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
