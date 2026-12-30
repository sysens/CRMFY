import { QueueConfigValues } from "@/lib/constants"
import { SLA } from "@/lib/server/telegram/config/constants"
import { prisma } from "../db"
import { createQueue } from "../queue"
import { acquireOnceLock } from "./guard"
import { chatAcceptTimeoutTriggerSchema, timeBasedTriggerSchema } from "./schemas"
import type { TimeBasedAutomationJob } from "./types"

const timerQueue = createQueue<TimeBasedAutomationJob>(QueueConfigValues.TIME_BASED_AUTOMATION_QUEUE)

/** Cron shu muddatgacha to'xtab qolsa ham, o'tkazib yuborilgan suhbatlar keyin olinadi. */
const CHAT_TIMEOUT_CATCH_UP_MS = 60 * 60_000
const CHAT_TIMEOUT_BATCH_LIMIT = 500

async function addStageTimer(input: {
  workspaceId: string
  dealId: string
  ruleId: string
  stageId: string
  afterMinutes: number
  stageChangedAt: Date
  delayMs: number
  automationDepth: number
}) {
  const stageChangedAt = input.stageChangedAt.toISOString()
  await timerQueue.add(
    `time:${input.ruleId}:${input.dealId}:${stageChangedAt}`,
    {
      workspaceId: input.workspaceId,
      dealId: input.dealId,
      ruleId: input.ruleId,
      stageId: input.stageId,
      afterMinutes: input.afterMinutes,
      stageChangedAt,
      // Zanjir chuqurligi kechikish orqali ham saqlanadi (sekin rekursiya ham cheklanadi).
      automationDepth: input.automationDepth,
    },
    { delay: input.delayMs, maxAttempts: 3 }
  )
}

/** Bitim bosqichga kirdi: shu bosqichning barcha vaqtli qoidalariga taymer qo'yiladi. */
export async function scheduleTimeBasedRules(input: {
  workspaceId: string
  dealId: string
  stageId: string
  automationDepth?: number
}) {
  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, triggerType: "time_based" },
    select: { id: true, pipelineId: true, triggerConfigJson: true },
  })
  const matching = rules.flatMap((rule) => {
    const parsed = timeBasedTriggerSchema.safeParse(rule.triggerConfigJson)
    return parsed.success && parsed.data.stageId === input.stageId
      ? [{ ...rule, afterMinutes: parsed.data.afterMinutes }]
      : []
  })
  if (matching.length === 0) return

  const deal = await prisma.deal.findFirst({
    where: { id: input.dealId, workspaceId: input.workspaceId },
    select: { stageId: true, pipelineId: true, stageChangedAt: true, deletedAt: true },
  })
  if (!deal || deal.deletedAt || deal.stageId !== input.stageId) return

  for (const rule of matching) {
    if (rule.pipelineId && rule.pipelineId !== deal.pipelineId) continue
    await addStageTimer({
      workspaceId: input.workspaceId,
      dealId: input.dealId,
      ruleId: rule.id,
      stageId: input.stageId,
      afterMinutes: rule.afterMinutes,
      stageChangedAt: deal.stageChangedAt ?? new Date(),
      delayMs: rule.afterMinutes * 60_000,
      automationDepth: input.automationDepth ?? 0,
    })
  }
}

/**
 * Yangi, o'zgartirilgan yoki qayta yoqilgan vaqtli qoida: bosqichda turgan bitimlarga ham taymer qo'yiladi.
 * Muddati allaqachon o'tgan bitimlar olinmaydi, aks holda eski mijozlarga birdan ommaviy xabar ketardi.
 */
export async function scheduleRuleForWaitingDeals(rule: {
  id: string
  workspaceId: string
  pipelineId: string | null
  triggerConfigJson: unknown
}) {
  const parsed = timeBasedTriggerSchema.safeParse(rule.triggerConfigJson)
  if (!parsed.success) return
  const { stageId, afterMinutes } = parsed.data
  const now = Date.now()

  const deals = await prisma.deal.findMany({
    where: {
      workspaceId: rule.workspaceId,
      stageId,
      deletedAt: null,
      stageChangedAt: { gt: new Date(now - afterMinutes * 60_000) },
      ...(rule.pipelineId ? { pipelineId: rule.pipelineId } : {}),
    },
    select: { id: true, stageChangedAt: true },
  })

  await Promise.all(
    deals.map((deal) =>
      addStageTimer({
        workspaceId: rule.workspaceId,
        dealId: deal.id,
        ruleId: rule.id,
        stageId,
        afterMinutes,
        stageChangedAt: deal.stageChangedAt,
        delayMs: deal.stageChangedAt.getTime() + afterMinutes * 60_000 - now,
        automationDepth: 0,
      })
    )
  )
}

/**
 * Har daqiqada cron chaqiradi: mijoz xabari qoidada kiritilgan daqiqadan beri javobsiz turgan
 * suhbatlarni worker navbatiga qo'yadi. Qoida saqlanishidan oldin muddati o'tganlar olinmaydi.
 */
export async function enqueueDueChatTimeouts(): Promise<void> {
  const now = Date.now()
  const rules = await prisma.automationRule.findMany({
    where: { enabled: true, triggerType: "chat_accept_timeout" },
    select: { id: true, workspaceId: true, triggerConfigJson: true, updatedAt: true },
  })

  for (const rule of rules) {
    const parsed = chatAcceptTimeoutTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsed.success) continue
    const { afterMinutes, assignedUserId, conversationId } = parsed.data
    // slaBreachAt = mijoz xabari vaqti + SLA.BREACH_THRESHOLD (qarang: startConversationSla).
    const breachAtForDueTime = (dueAt: number) => new Date(dueAt - afterMinutes * 60_000 + SLA.BREACH_THRESHOLD)

    const conversations = await prisma.conversation.findMany({
      where: {
        workspaceId: rule.workspaceId,
        deletedAt: null,
        blockedAt: null,
        archivedAt: null,
        slaBreachAt: {
          gt: breachAtForDueTime(Math.max(rule.updatedAt.getTime(), now - CHAT_TIMEOUT_CATCH_UP_MS)),
          lte: breachAtForDueTime(now),
        },
        ...(conversationId ? { id: conversationId } : {}),
        ...(assignedUserId ? { assignedUserId } : {}),
      },
      select: { id: true, slaBreachAt: true },
      orderBy: { slaBreachAt: "desc" },
      take: CHAT_TIMEOUT_BATCH_LIMIT,
    })

    for (const conversation of conversations) {
      if (!conversation.slaBreachAt) continue
      const slaBreachAt = conversation.slaBreachAt.toISOString()
      const lockKey = `automation:chat-timeout:${rule.id}:${conversation.id}:${slaBreachAt}`
      // Qulf olinmasa keyingi daqiqada qayta uriniladi: aks holda qoida har daqiqada takrorlanardi.
      if (!(await acquireOnceLock(lockKey, (2 * CHAT_TIMEOUT_CATCH_UP_MS) / 1000, false))) continue
      await timerQueue.add(lockKey, {
        kind: "chat_timeout",
        workspaceId: rule.workspaceId,
        ruleId: rule.id,
        conversationId: conversation.id,
        slaBreachAt,
      })
    }
  }
}
