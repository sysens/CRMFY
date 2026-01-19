import { NextRequest, NextResponse } from "next/server"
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
      include: {
        assignedUser: true,
      }
    })

    for (const conv of breached) {
      await prisma.conversation.update({
        where: { id: conv.id },
        data: { slaStatus: "breached" }
      })

      if (conv.assignedUserId) {
        await prisma.notification.create({
          data: {
            workspaceId: conv.workspaceId,
            userId: conv.assignedUserId,
            type: "sla_breach",
            title: "SLA Breach",
            body: `Conversation ${conv.externalChatId} has breached SLA!`,
            link: `/inbox?id=${conv.id}`
          }
        })
      }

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
    console.error("SLA check error:", error)
    return NextResponse.json({ error: "Internal error" }, { status: 500 })
  }
}
