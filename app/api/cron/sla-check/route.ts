import { NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/server/logger"
import { prisma } from "@/lib/server/db"
import { emitEvent } from "@/lib/server/events"
import { broadcastRealtime } from "@/lib/server/realtime"
import { verifyCronAuth } from "@/lib/server/cron-auth"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"

interface BreachedConversationRow {
  id: string
  workspaceId: string
  externalChatId: string
  assignedUserId: string | null
  dealId: string | null
  leadId: string | null
  slaBreachAt: Date | null
}

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  try {
    const now = new Date()
    
    const breached = (await prisma.conversation.findMany({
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
        dealId: true,
        leadId: true,
        slaBreachAt: true,
      }
    })) as BreachedConversationRow[]

    if (breached.length === 0) {
      return NextResponse.json({ processed: 0 })
    }

    const breachedIds = breached.map((conversation: BreachedConversationRow) => conversation.id)

    await prisma.conversation.updateMany({
      where: { id: { in: breachedIds } },
      data: { slaStatus: "breached" }
    })

    const notifications = breached
      .filter((conversation: BreachedConversationRow) => conversation.assignedUserId)
      .map((conversation: BreachedConversationRow) => ({
        workspaceId: conversation.workspaceId,
        userId: conversation.assignedUserId!,
        type: "sla_breach",
        title: "SLA Breach",
        body: `Conversation ${conversation.externalChatId} has breached SLA!`,
        link: `/inbox?id=${conversation.id}`
      }))

    if (notifications.length > 0) {
      await prisma.notification.createMany({
        data: notifications,
        skipDuplicates: true,
      })
    }

    for (const conversation of breached) {
      broadcastRealtime(conversation.workspaceId, {
        type: "sla.breached",
        payload: {
          conversationId: conversation.id,
          externalChatId: conversation.externalChatId
        }
      })

      await emitEvent({
        name: "chat.accept_timeout",
        workspaceId: conversation.workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        payload: {
          conversationId: conversation.id,
          externalChatId: conversation.externalChatId,
          assignedUserId: conversation.assignedUserId,
          dealId: conversation.dealId,
          leadId: conversation.leadId,
          slaBreachAt: conversation.slaBreachAt?.toISOString() ?? null,
        },
      })
    }

    return NextResponse.json({ processed: breached.length })
  } catch (error) {
    logger.error({ err: error }, "SLA check error")
    return NextResponse.json({ error: "Internal error" }, { status: 500 })
  }
}
