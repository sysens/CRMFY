import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { forbidden, handleApiError } from "@/lib/server/responses"
import { Prisma } from "@prisma/client"

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!auth.user.isAdmin) {
    return forbidden("Ruxsat yo'q")
  }

  const workspaceId = auth.workspace.id
  const url = new URL(req.url)
  const limitParam = parseInt(url.searchParams.get("limit") || "50")
  const offsetParam = parseInt(url.searchParams.get("offset") || "0")
  const limit = Math.min(isNaN(limitParam) ? 50 : limitParam, 100)
  const offset = isNaN(offsetParam) ? 0 : Math.max(0, offsetParam)
  const action = url.searchParams.get("action")
  const entityType = url.searchParams.get("entityType")

  const where: Prisma.AuditLogWhereInput = { workspaceId }
  if (action && action.trim()) where.action = action
  if (entityType && entityType.trim()) where.entityType = entityType

  const [total, logs] = await prisma.$transaction([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        payload: true,
        ipAddress: true,
        createdAt: true,
        user: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
    }),
  ])

  return NextResponse.json({ logs, total })
})
