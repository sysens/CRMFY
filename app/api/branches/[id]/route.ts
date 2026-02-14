import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"

type RouteParams = { params: Promise<{ id: string }> }

export async function PATCH(
  req: NextRequest,
  { params }: RouteParams
) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
  }

  try {
    const { name, address } = await req.json()
    const branch = await prisma.branch.update({
      where: { id, workspaceId: auth.workspace.id },
      data: { name, address },
    })

    return NextResponse.json({ branch })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: RouteParams
) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
  }

  try {
    await prisma.branch.delete({
      where: { id, workspaceId: auth.workspace.id },
    })

    return NextResponse.json({ success: true })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
