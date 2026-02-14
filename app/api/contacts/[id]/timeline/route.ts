import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"

type RouteParams = { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "contacts", "view"))) {
    return NextResponse.json({ error: "Missing permission: contacts:view" }, { status: 403 })
  }

  const { id } = await params
  const contact = await prisma.contact.findUnique({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (!(await canAccessEntity(auth, contact, "contacts:view_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const events = await prisma.timelineEvent.findMany({
    where: { entityId: contact.id, workspaceId: auth.workspace.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  })

  return NextResponse.json({ events })
}
