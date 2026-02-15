import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })

  if (!auth.workspace) return NextResponse.json({ error: "Workspace topilmadi" }, { status: 400 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "analytics", "view"))) {
    return NextResponse.json({ error: "Missing permission: analytics:view" }, { status: 403 })
  }
  const workspaceId = auth.workspace.id
  const canViewAllDeals = await hasPermissionForAuth(auth, "deals:view_all")
  const ownerScope = canViewAllDeals ? undefined : auth.user.id

  const [wonDeals, openDeals, stages] = await Promise.all([
    prisma.deal.findMany({
      where: {
        workspaceId,
        status: "won",
        deletedAt: null,
        ...(ownerScope ? { ownerId: ownerScope } : {}),
      },
      select: {
        id: true,
        createdAt: true,
        closedAt: true,
      }
    }),
    prisma.deal.findMany({
      where: {
        workspaceId,
        status: "open",
        deletedAt: null,
        ...(ownerScope ? { ownerId: ownerScope } : {}),
      },
      select: {
        id: true,
        stageId: true,
        stageChangedAt: true,
      }
    }),
    prisma.stage.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true, name: true }
    })
  ])

  let totalDays = 0
  let count = 0
  for (const deal of wonDeals) {
    if (deal.closedAt) {
      const diff = deal.closedAt.getTime() - deal.createdAt.getTime()
      totalDays += diff / (1000 * 60 * 60 * 24)
      count++
    }
  }

  const averageVelocityDays = count > 0 ? totalDays / count : 0

  const stageVelocity: Record<string, { totalDays: number, count: number }> = {}
  for (const deal of openDeals) {
    const diff = Date.now() - deal.stageChangedAt.getTime()
    const days = diff / (1000 * 60 * 60 * 24)
    if (!stageVelocity[deal.stageId]) stageVelocity[deal.stageId] = { totalDays: 0, count: 0 }
    stageVelocity[deal.stageId].totalDays += days
    stageVelocity[deal.stageId].count++
  }

  const stageStats = stages.map(s => ({
    stageId: s.id,
    stageName: s.name,
    avgDaysInStage: stageVelocity[s.id] ? stageVelocity[s.id].totalDays / stageVelocity[s.id].count : 0,
    dealCount: stageVelocity[s.id] ? stageVelocity[s.id].count : 0
  }))

  return NextResponse.json({
    averageVelocityDays,
    stageStats
  })
}
