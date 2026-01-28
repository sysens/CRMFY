import { NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/server/logger"
import { prisma } from "@/lib/server/db"
import { broadcastRealtime } from "@/lib/server/realtime"
import { verifyCronAuth } from "@/lib/server/cron-auth"

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  try {
    const now = new Date()
    
    const breached = await prisma.conversation.findMany({
      where: {
        slaBreachAt: { lt: now },
        slaStatus: "ok",
        deletedAt: null,
      },
      select: {
        id: true,
        workspaceId: true,
        externalChatId: true,
        assignedUserId: true,
      }
    })

    if (breached.length === 0) {
      return NextResponse.json({ processed: 0 })
    }

    const breachedIds = breached.map(c => c.id)

    await prisma.conversation.updateMany({
      where: { id: { in: breachedIds } },
      data: { slaStatus: "breached" }
    })

    const notifications = breached
      .filter(conv => conv.assignedUserId)
      .map(conv => ({
        workspaceId: conv.workspaceId,
        userId: conv.assignedUserId!,
        type: "sla_breach",
        title: "SLA Breach",
        body: `Conversation ${conv.externalChatId} has breached SLA!`,
        link: `/inbox?id=${conv.id}`
      }))

    if (notifications.length > 0) {
      await prisma.notification.createMany({
        data: notifications,
        skipDuplicates: true,
      })
    }

    for (const conv of breached) {
      broadcastRealtime(conv.workspaceId, {
        type: "sla.breached",
        payload: {
          conversationId: conv.id,
          externalChatId: conv.externalChatId
        }
      })
    }

    return NextResponse.json({ processed: breached.length })
  } catch (error) {
    logger.error({ err: error }, "SLA check error")
    return NextResponse.json({ error: "Internal error" }, { status: 500 })
  }
}
