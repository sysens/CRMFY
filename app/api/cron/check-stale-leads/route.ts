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

interface StaleDealNotification {
  workspaceId: string
  userId: string
  type: string
  title: string
  body: string
  link: string
  dedupeKey: string
}

/** Bitta workspace + bitta chegara guruhi uchun ko'pi bilan shuncha bitim olinadi. */
const MAX_DEALS_PER_THRESHOLD_GROUP = 1000

function buildStaleDealNotificationDedupeKey(deal: {
  id: string
  stageId: string
  stageChangedAt: Date
}): string {
  return `stale_deal:${deal.id}:${deal.stageId}:${deal.stageChangedAt.toISOString()}`
}

function cutoffForDays(now: Date, days: number): Date {
  const limitDate = new Date(now)
  limitDate.setDate(limitDate.getDate() - days)
  return limitDate
}

/**
 * Bitta workspace uchun: bosqichlarni `maxInactiveDays` qiymati bo'yicha guruhlaymiz va
 * har bir guruh uchun o'z chegarasi bilan SQL'da filtrlaymiz (eng katta chegara bilan
 * hamma bitimlarni xotiraga yuklash o'rniga).
 */
async function collectStaleDealNotifications(workspaceId: string, now: Date): Promise<StaleDealNotification[]> {
  const stages = (await prisma.stage.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      maxInactiveDays: { gt: 0 },
      pipeline: { deletedAt: null },
    },
    select: {
      id: true,
      name: true,
      maxInactiveDays: true,
    },
  })) as StaleStageRow[]

  if (stages.length === 0) return []

  const stageMap = new Map(stages.map((stage: StaleStageRow) => [stage.id, stage] as const))
  const stageIdsByDays = new Map<number, string[]>()
  for (const stage of stages) {
    const list = stageIdsByDays.get(stage.maxInactiveDays)
    if (list) list.push(stage.id)
    else stageIdsByDays.set(stage.maxInactiveDays, [stage.id])
  }

  const notifications: StaleDealNotification[] = []

  for (const [days, stageIds] of stageIdsByDays) {
    const limitDate = cutoffForDays(now, days)
    const deals = (await prisma.deal.findMany({
      where: {
        workspaceId,
        stageId: { in: stageIds },
        status: "open",
        stageChangedAt: { lt: limitDate },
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
      },
      orderBy: { stageChangedAt: "asc" },
      take: MAX_DEALS_PER_THRESHOLD_GROUP,
    })) as PotentialStaleDealRow[]

    for (const deal of deals) {
      const stage = stageMap.get(deal.stageId)
      if (!stage || !deal.ownerId) continue
      // Himoya: SQL filtri allaqachon shu chegarani qo'llagan.
      if (!(deal.stageChangedAt < limitDate)) continue

      logger.warn({ dealId: deal.id, stageName: stage.name }, "Deal is stale")

      notifications.push({
        workspaceId: deal.workspaceId,
        userId: deal.ownerId,
        type: "stale_deal",
        title: "Bitim harakatsiz qoldi",
        body: `"${deal.title}" bitimi "${stage.name}" bosqichida ${stage.maxInactiveDays} kundan beri harakatsiz`,
        link: `/deals?id=${deal.id}`,
        dedupeKey: buildStaleDealNotificationDedupeKey(deal),
      })
    }
  }

  return notifications
}

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  try {
    const now = new Date()

    // Faqat stale-chegarasi bor bosqichlari mavjud workspace'lar (distinct) —
    // keyin har bir workspace alohida qayta ishlanadi.
    const workspaceRows = (await prisma.stage.findMany({
      where: {
        deletedAt: null,
        maxInactiveDays: { gt: 0 },
      },
      select: { workspaceId: true },
      distinct: ["workspaceId"],
    })) as Array<{ workspaceId: string }>

    let createdCount = 0
    let evaluatedCount = 0
    const failedWorkspaces: string[] = []

    for (const { workspaceId } of workspaceRows) {
      try {
        const notifications = await collectStaleDealNotifications(workspaceId, now)
        evaluatedCount += notifications.length

        if (notifications.length > 0) {
          const result = await prisma.notification.createMany({
            data: notifications,
            skipDuplicates: true,
          })
          createdCount += result.count
        }
      } catch (error) {
        failedWorkspaces.push(workspaceId)
        logger.error({ err: error, workspaceId }, "Check stale leads failed for workspace")
      }
    }

    return NextResponse.json({
      success: true,
      alertedCount: createdCount,
      evaluatedCount,
      workspaces: workspaceRows.length,
      ...(failedWorkspaces.length > 0 ? { failedWorkspaces: failedWorkspaces.length } : {}),
    })
  } catch (error) {
    logger.error({ err: error }, "Check stale leads cron failed")
    return NextResponse.json({ error: "Internal error" }, { status: 500 })
  }
}
