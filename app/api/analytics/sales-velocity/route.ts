import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })

  if (!auth.workspace) return NextResponse.json({ error: "Workspace topilmadi" }, { status: 400 })
  const workspaceId = auth.workspace.id

  // Calculate average time spent in each stage for WON deals
  const wonDeals = await prisma.deal.findMany({
    where: {
      workspaceId,
      status: "won",
      deletedAt: null,
    },
    select: {
      id: true,
      createdAt: true,
      closedAt: true,
    }
  })

  // Basic velocity: Average days from creation to close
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

  // More granular: Average time in CURRENT stage for open deals
  const openDeals = await prisma.deal.findMany({
    where: {
      workspaceId,
      status: "open",
      deletedAt: null,
    },
    select: {
      id: true,
      stageId: true,
      stageChangedAt: true,
    }
  })

  const stageVelocity: Record<string, { totalDays: number, count: number }> = {}
  for (const deal of openDeals) {
    const diff = Date.now() - deal.stageChangedAt.getTime()
    const days = diff / (1000 * 60 * 60 * 24)
    if (!stageVelocity[deal.stageId]) stageVelocity[deal.stageId] = { totalDays: 0, count: 0 }
    stageVelocity[deal.stageId].totalDays += days
    stageVelocity[deal.stageId].count++
  }

  const stages = await prisma.stage.findMany({
    where: { workspaceId, deletedAt: null },
    select: { id: true, name: true }
  })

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
