import { NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { verifyCronAuth } from "@/lib/server/cron-auth"

/**
 * Xavfsiz retention tozalash.
 *
 * Eslatma:
 *  - TimelineEvent (mijoz tarixi) bu yerda O'CHIRILMAYDI — u biznes ma'lumoti.
 *  - Trash (o'chirilgan bitim/kontakt/vazifa...) bu yerda o'chirilmaydi —
 *    buni worker'dagi `purgeOldTrash` (lib/server/trash.ts) bog'liqliklarni tekshirib bajaradi.
 *  - Har bir qadam alohida, kichik partiyalarda (id bo'yicha) o'chiriladi: bitta katta
 *    tranzaksiya yo'q, bitta qadamdagi xato boshqalarini to'xtatmaydi.
 */

const BATCH_SIZE = 1000
const MAX_ITERATIONS_PER_STEP = 50

type IdRow = { id: string }

interface CleanupStep {
  name: string
  findBatch: () => Promise<IdRow[]>
  deleteByIds: (ids: string[]) => Promise<{ count: number }>
}

async function deleteInBatches(step: CleanupStep): Promise<number> {
  let total = 0
  for (let iteration = 0; iteration < MAX_ITERATIONS_PER_STEP; iteration += 1) {
    const rows = await step.findBatch()
    if (rows.length === 0) break

    const result = await step.deleteByIds(rows.map((row) => row.id))
    total += result.count

    // Hech narsa o'chmadi (masalan, parallel jarayon allaqachon o'chirgan) yoki
    // oxirgi partiya — tsiklni to'xtatamiz.
    if (result.count === 0 || rows.length < BATCH_SIZE) break
  }
  return total
}

function daysAgo(now: Date, days: number): Date {
  const date = new Date(now)
  date.setDate(date.getDate() - days)
  return date
}

function buildCleanupSteps(now: Date): CleanupStep[] {
  const thirtyDaysAgo = daysAgo(now, 30)
  const ninetyDaysAgo = daysAgo(now, 90)
  const select = { id: true } as const

  // "Taklifni qabul qilmagan" holati faqat ishlatilmagan onboarding tokenlar orqali aniqlanadi
  // (members route: isPendingInvitedUser). Shuning uchun hali faollashmagan foydalanuvchining tokeni
  // muddati o'tsa ham qoladi, ishlatilgan token esa foydalanuvchida ishlatilmagan token qolmagandagina o'chadi.
  const onboardingTokenWhere: Prisma.OnboardingTokenWhereInput = {
    expiresAt: { lt: now },
    OR: [
      { usedAt: { not: null }, user: { onboardingTokens: { none: { usedAt: null } } } },
      { usedAt: null, user: { onboardingTokens: { some: { usedAt: { not: null } } } } },
      { usedAt: null, user: { passwordResetTokens: { some: { usedAt: { not: null } } } } },
    ],
  }

  return [
    {
      name: "expiredSessions",
      findBatch: () => prisma.session.findMany({ where: { expiresAt: { lt: now } }, select, take: BATCH_SIZE }),
      deleteByIds: (ids) => prisma.session.deleteMany({ where: { id: { in: ids }, expiresAt: { lt: now } } }),
    },
    {
      name: "expiredRefreshTokens",
      findBatch: () => prisma.refreshToken.findMany({ where: { expiresAt: { lt: now } }, select, take: BATCH_SIZE }),
      deleteByIds: (ids) => prisma.refreshToken.deleteMany({ where: { id: { in: ids }, expiresAt: { lt: now } } }),
    },
    // Parol tiklash tokenlaridan oldin turishi shart: ishlatilgan reset token — faollashganlik belgisi.
    {
      name: "expiredOnboardingTokens",
      findBatch: () => prisma.onboardingToken.findMany({ where: onboardingTokenWhere, select, take: BATCH_SIZE }),
      deleteByIds: (ids) => prisma.onboardingToken.deleteMany({ where: { id: { in: ids }, ...onboardingTokenWhere } }),
    },
    {
      name: "expiredPasswordResetTokens",
      findBatch: () => prisma.passwordResetToken.findMany({ where: { expiresAt: { lt: now } }, select, take: BATCH_SIZE }),
      deleteByIds: (ids) =>
        prisma.passwordResetToken.deleteMany({ where: { id: { in: ids }, expiresAt: { lt: now } } }),
    },
    {
      name: "processedOutboxEvents",
      findBatch: () =>
        prisma.outboxEvent.findMany({
          where: { status: "PROCESSED", updatedAt: { lt: thirtyDaysAgo } },
          select,
          take: BATCH_SIZE,
        }),
      deleteByIds: (ids) =>
        prisma.outboxEvent.deleteMany({
          where: { id: { in: ids }, status: "PROCESSED", updatedAt: { lt: thirtyDaysAgo } },
        }),
    },
    {
      name: "readNotifications",
      findBatch: () =>
        prisma.notification.findMany({
          where: { isRead: true, createdAt: { lt: ninetyDaysAgo } },
          select,
          take: BATCH_SIZE,
        }),
      deleteByIds: (ids) =>
        prisma.notification.deleteMany({
          where: { id: { in: ids }, isRead: true, createdAt: { lt: ninetyDaysAgo } },
        }),
    },
    {
      name: "webhookLogs",
      findBatch: () =>
        prisma.webhookLog.findMany({ where: { createdAt: { lt: thirtyDaysAgo } }, select, take: BATCH_SIZE }),
      deleteByIds: (ids) =>
        prisma.webhookLog.deleteMany({ where: { id: { in: ids }, createdAt: { lt: thirtyDaysAgo } } }),
    },
  ]
}

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  const steps = buildCleanupSteps(new Date())
  const cleaned: Record<string, number> = {}
  const errors: string[] = []

  for (const step of steps) {
    try {
      cleaned[step.name] = await deleteInBatches(step)
    } catch (error) {
      cleaned[step.name] = 0
      errors.push(step.name)
      logger.error({ err: error, step: step.name }, "Cleanup cron step failed")
    }
  }

  logger.info({ cleaned, errors }, "Cleanup cron completed")

  if (errors.length === steps.length) {
    return NextResponse.json({ error: "Cleanup failed", cleaned, errors }, { status: 500 })
  }

  return NextResponse.json({
    success: errors.length === 0,
    cleaned,
    ...(errors.length > 0 ? { errors } : {}),
  })
}
