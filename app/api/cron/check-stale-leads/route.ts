import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { verifyCronAuth } from "@/lib/server/cron-auth"
import { logger } from "@/lib/server/logger"

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  try {
    const stages = await prisma.stage.findMany({
      where: { deletedAt: null },
    })

    let alertedCount = 0

    for (const stage of stages) {
      const limitDate = new Date()
      limitDate.setDate(limitDate.getDate() - stage.maxInactiveDays)

      const staleDeals = await prisma.deal.findMany({
        where: {
          stageId: stage.id,
          status: "open",
          stageChangedAt: { lt: limitDate },
          deletedAt: null,
        },
        include: {
          owner: true,
          workspace: {
            include: {
              channelAccounts: {
                where: { provider: "telegram" },
                take: 1,
              }
            }
          }
        },
      })

      for (const deal of staleDeals) {
        logger.warn({ dealId: deal.id, stageName: stage.name }, "Deal is stale")
        
        if (deal.ownerId) {
          await prisma.notification.create({
            data: {
              workspaceId: deal.workspaceId,
              userId: deal.ownerId,
              type: "stale_deal",
              title: "Stale Deal Alert",
              body: `Deal "${deal.title}" has been inactive in ${stage.name} stage`,
              link: `/deals?id=${deal.id}`
            }
          })
        }
        
        alertedCount++
      }
    }

    return NextResponse.json({ success: true, alertedCount })
  } catch (error) {
    logger.error({ err: error }, "Check stale leads cron failed")
    return NextResponse.json({ error: "Internal error" }, { status: 500 })
  }
}
