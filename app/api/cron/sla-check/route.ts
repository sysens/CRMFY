import { NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/server/logger"
import { prisma } from "@/lib/server/db"
import { emitEvent } from "@/lib/server/events"
import { broadcastRealtime } from "@/lib/server/realtime"
import { verifyCronAuth } from "@/lib/server/cron-auth"
import { listLeadSlaEnabledWorkspaceIds } from "@/lib/server/workspace-automation-settings"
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

/** Bitta cron ishga tushishida qayta ishlanadigan suhbatlar chegarasi. */
const SLA_CHECK_BATCH_LIMIT = 1000

/**
 * Suhbat SLA (qabul qilish vaqti) tekshiruvi.
 *
 *  - `slaStatus = "breached"` belgisi va `chat.accept_timeout` eventi barcha workspace'lar
 *    uchun saqlanadi: bu event faqat foydalanuvchi o'zi sozlagan avtomatlashtirish
 *    ("chat_accept_timeout" trigger) va webhook obunalarini ishga tushiradi — ya'ni
 *    o'z-o'zidan opt-in.
 *  - Qattiq kodlangan xodim bildirishnomalari va realtime ogohlantirish esa faqat
 *    SLA yoqilgan workspace'larda yuboriladi (default o'chiq; qarang:
 *    lib/server/workspace-automation-settings.ts).
 */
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
      },
      orderBy: { slaBreachAt: "asc" },
      take: SLA_CHECK_BATCH_LIMIT,
    })) as BreachedConversationRow[]

    if (breached.length === 0) {
      return NextResponse.json({ processed: 0, notified: 0 })
    }

    const breachedIds = breached.map((conversation: BreachedConversationRow) => conversation.id)

    await prisma.conversation.updateMany({
      where: { id: { in: breachedIds }, slaStatus: "ok" },
      data: { slaStatus: "breached" }
    })

    const workspaceIds = Array.from(
      new Set(breached.map((conversation: BreachedConversationRow) => conversation.workspaceId))
    )
    const slaEnabledWorkspaceIds = new Set(await listLeadSlaEnabledWorkspaceIds(workspaceIds))

    const notifiable = breached.filter((conversation: BreachedConversationRow) =>
      slaEnabledWorkspaceIds.has(conversation.workspaceId)
    )

    const notifications = notifiable
      .filter((conversation: BreachedConversationRow) => conversation.assignedUserId)
      .map((conversation: BreachedConversationRow) => ({
        workspaceId: conversation.workspaceId,
        userId: conversation.assignedUserId!,
        type: "sla_breach",
        title: "SLA buzildi",
        body: `Suhbat ${conversation.externalChatId} belgilangan vaqtda qabul qilinmadi`,
        link: `/inbox?id=${conversation.id}`,
        dedupeKey: `sla_breach:${conversation.id}:${conversation.slaBreachAt?.toISOString() ?? "none"}`,
      }))

    let notified = 0
    if (notifications.length > 0) {
      const result = await prisma.notification.createMany({
        data: notifications,
        skipDuplicates: true,
      })
      notified = result.count
    }

    for (const conversation of notifiable) {
      broadcastRealtime(conversation.workspaceId, {
        type: "sla.breached",
        payload: {
          conversationId: conversation.id,
          externalChatId: conversation.externalChatId
        }
      })
    }

    for (const conversation of breached) {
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

    return NextResponse.json({ processed: breached.length, notified })
  } catch (error) {
    logger.error({ err: error }, "SLA check error")
    return NextResponse.json({ error: "Internal error" }, { status: 500 })
  }
}
