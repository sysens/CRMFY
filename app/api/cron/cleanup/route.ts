import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { verifyCronAuth } from "@/lib/server/cron-auth"

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  const thirtyDaysAgo = new Date()
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

  const ninetyDaysAgo = new Date()
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90)

  try {
    const [deletedDeals, deletedContacts, deletedTasks, deletedTimelineEvents] = await prisma.$transaction([
      prisma.deal.deleteMany({
        where: {
          deletedAt: {
            lt: thirtyDaysAgo,
            not: null,
          },
        },
      }),
      prisma.contact.deleteMany({
        where: {
          deletedAt: {
            lt: thirtyDaysAgo,
            not: null,
          },
        },
      }),
      prisma.task.deleteMany({
        where: {
          deletedAt: {
            lt: thirtyDaysAgo,
            not: null,
          },
        },
      }),
      prisma.timelineEvent.deleteMany({
        where: {
          createdAt: {
            lt: ninetyDaysAgo,
          },
        },
      }),
    ])

    logger.info({
      deals: deletedDeals.count,
      contacts: deletedContacts.count,
      tasks: deletedTasks.count,
      timelineEvents: deletedTimelineEvents.count,
    }, "Cleanup cron completed")

    return NextResponse.json({
      success: true,
      cleaned: {
        deals: deletedDeals.count,
        contacts: deletedContacts.count,
        tasks: deletedTasks.count,
        timelineEvents: deletedTimelineEvents.count,
      }
    })
  } catch (error) {
    logger.error({ err: error }, "Cleanup cron failed")
    return NextResponse.json({ error: "Cleanup failed" }, { status: 500 })
  }
}
