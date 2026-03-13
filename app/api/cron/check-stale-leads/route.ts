import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { verifyCronAuth } from "@/lib/server/cron-auth"
import { logger } from "@/lib/server/logger"

interface StaleStageRow {
  id: string
  name: string
  maxInactiveDays: number
}

interface PotentialStaleDealRow {
  id: string
  title: string
  stageId: string
  stageChangedAt: Date
  workspaceId: string
  ownerId: string | null
}

function buildStaleDealNotificationDedupeKey(deal: {
  id: string
  stageId: string
  stageChangedAt: Date
}): string {
  return `stale_deal:${deal.id}:${deal.stageId}:${deal.stageChangedAt.toISOString()}`
}

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  try {
    const stages = (await prisma.stage.findMany({
      where: { 
        deletedAt: null,
        maxInactiveDays: { gt: 0 }
      },
      select: {
        id: true,
        name: true,
        maxInactiveDays: true,
      }
    })) as StaleStageRow[]

    if (stages.length === 0) {
      return NextResponse.json({ success: true, alertedCount: 0 })
    }

    const stageIds = stages.map((stage: StaleStageRow) => stage.id)
    const stageMap = new Map(stages.map((stage: StaleStageRow) => [stage.id, stage] as const))

    const now = new Date()
    const maxDays = Math.max(...stages.map((stage: StaleStageRow) => stage.maxInactiveDays))
    const oldestLimitDate = new Date()
    oldestLimitDate.setDate(oldestLimitDate.getDate() - maxDays)

    const potentialStaleDeals = (await prisma.deal.findMany({
      where: {
        stageId: { in: stageIds },
        status: "open",
        stageChangedAt: { lt: oldestLimitDate },
        deletedAt: null,
        ownerId: { not: null },
      },
      select: {
        id: true,
        title: true,
        stageId: true,
        stageChangedAt: true,
        workspaceId: true,
        ownerId: true,
      }
    })) as PotentialStaleDealRow[]

    const notifications: {
      workspaceId: string
      userId: string
      type: string
      title: string
      body: string
      link: string
      dedupeKey: string
    }[] = []

    for (const deal of potentialStaleDeals) {
      const stage = stageMap.get(deal.stageId)
      if (!stage) continue

      const limitDate = new Date(now)
      limitDate.setDate(limitDate.getDate() - stage.maxInactiveDays)

      if (deal.stageChangedAt < limitDate && deal.ownerId) {
        logger.warn({ dealId: deal.id, stageName: stage.name }, "Deal is stale")
        
        notifications.push({
          workspaceId: deal.workspaceId,
          userId: deal.ownerId,
          type: "stale_deal",
          title: "Stale Deal Alert",
          body: `Deal "${deal.title}" has been inactive in ${stage.name} stage`,
          link: `/deals?id=${deal.id}`,
          dedupeKey: buildStaleDealNotificationDedupeKey(deal),
        })
      }
    }

    let createdCount = 0
    if (notifications.length > 0) {
      const result = await prisma.notification.createMany({
        data: notifications,
        skipDuplicates: true,
      })
      createdCount = result.count
    }

    return NextResponse.json({
      success: true,
      alertedCount: createdCount,
      evaluatedCount: notifications.length,
    })
  } catch (error) {
    logger.error({ err: error }, "Check stale leads cron failed")
    return NextResponse.json({ error: "Internal error" }, { status: 500 })
  }
}
