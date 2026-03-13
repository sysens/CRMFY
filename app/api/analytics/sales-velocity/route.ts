import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { canViewAnalyticsForAuth, hasPermissionForAuth } from "@/lib/server/permissions"

interface StageDealStat {
  id: string
  title: string
  daysInStage: number
}

interface StageRow {
  id: string
  name: string
}

interface StageVelocityAccumulator {
  totalDays: number
  count: number
  deals: StageDealStat[]
}

export async function GET(_req: NextRequest) {
  const auth = await getAuth(_req)
  if (!auth) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })
  if (!auth.workspace) return NextResponse.json({ error: "Workspace topilmadi" }, { status: 400 })
  if (!auth.membership) return NextResponse.json({ error: "Ruxsat berilmagan" }, { status: 403 })
  if (!(await canViewAnalyticsForAuth(auth))) {
    return NextResponse.json({ error: "Sizda analitikani ko'rish huquqi yo'q" }, { status: 403 })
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
      },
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
        title: true,
        stageId: true,
        stageChangedAt: true,
      },
    }),
    prisma.stage.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true, name: true },
    }),
  ])

  let totalDays = 0
  let closedCount = 0
  for (const deal of wonDeals) {
    if (!deal.closedAt) continue
    const diffDays = (deal.closedAt.getTime() - deal.createdAt.getTime()) / (1000 * 60 * 60 * 24)
    totalDays += diffDays
    closedCount += 1
  }
  const averageVelocityDays = closedCount > 0 ? totalDays / closedCount : 0

  const stageVelocity: Record<string, StageVelocityAccumulator> = {}
  for (const deal of openDeals) {
    const diffDays = (Date.now() - deal.stageChangedAt.getTime()) / (1000 * 60 * 60 * 24)
    const current = stageVelocity[deal.stageId] ?? { totalDays: 0, count: 0, deals: [] }
    current.totalDays += diffDays
    current.count += 1
    current.deals.push({
      id: deal.id,
      title: deal.title || `Bitim ${deal.id.slice(0, 8)}`,
      daysInStage: Math.round(diffDays * 10) / 10,
    })
    stageVelocity[deal.stageId] = current
  }

  const stageStats = (stages as StageRow[]).map((stage: StageRow) => {
    const velocity = stageVelocity[stage.id]
    const avgDays = velocity && velocity.count > 0 ? velocity.totalDays / velocity.count : 0
    const deals = velocity
      ? [...velocity.deals].sort((a, b) => b.daysInStage - a.daysInStage).slice(0, 8)
      : []

    return {
      stageId: stage.id,
      stageName: stage.name,
      avgDaysInStage: avgDays,
      dealCount: velocity?.count ?? 0,
      deals,
    }
  })

  return NextResponse.json({
    averageVelocityDays,
    stageStats,
  })
}
