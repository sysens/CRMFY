/**
 * Salary background tasks — kechikish tekshiruvi va kunlik maosh accrual.
 * Worker process'da setInterval bilan chaqiriladi.
 *
 * Telegram bot integratsiyasi uchun TODO hooklari mavjud — bot token
 * va ROP chatId konfiguratsiya qilingach to'ldiriladi.
 */

import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"

// Kechikish tekshiruvi har 5 daqiqada bir marta runs bo'lishi mumkin,
// lekin har bir user uchun kuniga faqat bir marta penalty yoziladi.
// "Today" ni workspace soatiga ko'ra emas, UTC startOfDay'ga ko'ra olamiz —
// SalaryAdjustment.date ham UTC midnight.

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
}

function parseHHMM(value: string): { hour: number; minute: number } {
  const [hStr, mStr] = value.split(":")
  return {
    hour: Number.parseInt(hStr ?? "9", 10) || 0,
    minute: Number.parseInt(mStr ?? "0", 10) || 0,
  }
}

function isWorkingDay(workDaysJson: unknown, isoWeekday: number): boolean {
  if (!Array.isArray(workDaysJson)) return [1, 2, 3, 4, 5].includes(isoWeekday)
  return workDaysJson.includes(isoWeekday) || workDaysJson.includes(String(isoWeekday))
}

interface LatePenaltyOutcome {
  processed: number
  penaltiesCreated: number
}

/**
 * Har bir SalaryConfig egasi uchun bugun kech kelgani yo'qligini tekshiradi.
 * Kech kelgan bo'lsa, eng yuqori mos PenaltyRule asosida SalaryAdjustment yaratadi.
 * Idempotent: kun davomida qayta-qayta chaqirilsa ham bitta penalty qoladi.
 */
export async function processSalaryLatePenalties(now: Date = new Date()): Promise<LatePenaltyOutcome> {
  const utcDayStart = startOfUtcDay(now)
  const isoWeekday = now.getUTCDay() === 0 ? 7 : now.getUTCDay()

  const configs = await prisma.salaryConfig.findMany({
    select: {
      workspaceId: true,
      userId: true,
      workStartTime: true,
      workDaysJson: true,
    },
  })

  let processed = 0
  let penaltiesCreated = 0

  for (const config of configs) {
    if (!isWorkingDay(config.workDaysJson, isoWeekday)) continue

    const { hour, minute } = parseHHMM(config.workStartTime)
    const workStartDate = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, minute, 0)
    )

    const lateMinutes = Math.floor((now.getTime() - workStartDate.getTime()) / 60_000)
    if (lateMinutes < 1) continue

    // Bu user'da bugun allaqachon late penalty bormi?
    const existing = await prisma.salaryAdjustment.findFirst({
      where: {
        workspaceId: config.workspaceId,
        userId: config.userId,
        date: utcDayStart,
        kind: "PENALTY",
        description: { contains: "kech" },
      },
      select: { id: true },
    })
    if (existing) {
      processed += 1
      continue
    }

    // Bugun clock-in qildimi?
    const clockIn = await prisma.presenceLog.findFirst({
      where: {
        workspaceId: config.workspaceId,
        userId: config.userId,
        action: "CLOCK_IN",
        timestamp: { gte: utcDayStart },
      },
      orderBy: { timestamp: "asc" },
      select: { timestamp: true },
    })
    if (clockIn) {
      // Clock-in vaqti ish boshlanish vaqtidan keyin bo'lsa, shuni late deb hisoblaymiz.
      const clockInLateMinutes = Math.max(
        0,
        Math.floor((clockIn.timestamp.getTime() - workStartDate.getTime()) / 60_000)
      )
      if (clockInLateMinutes < 1) {
        processed += 1
        continue
      }
    }

    // Mos PenaltyRule'ni tanlaymiz: thresholdMinutes <= lateMinutes bo'lganlardan eng kattasi.
    const rules = await prisma.penaltyRule.findMany({
      where: {
        workspaceId: config.workspaceId,
        enabled: true,
        thresholdMinutes: { lte: lateMinutes },
      },
      orderBy: { thresholdMinutes: "desc" },
      take: 1,
    })

    const rule = rules[0]
    if (!rule) {
      processed += 1
      continue
    }

    await prisma.salaryAdjustment.create({
      data: {
        workspaceId: config.workspaceId,
        userId: config.userId,
        date: utcDayStart,
        kind: "PENALTY",
        amountCents: -rule.amountCents, // shtraf — manfiy
        description: `${rule.label} (${lateMinutes} daqiqa kech)`,
        metadata: {
          ruleId: rule.id,
          ruleCode: rule.code,
          lateMinutes,
        },
      },
    })

    // TODO[telegram-bot]: ROP'ga Telegram orqali signal yuborish:
    //   notifyTelegramBot({
    //     chatId: rop.telegramChatId,
    //     text: `${user.name} bugun ${lateMinutes} daqiqa kech keldi. Shtraf: ${rule.label}`,
    //   })
    // Notification model'iga ham yoziladi — keyingi sprintda.

    penaltiesCreated += 1
    processed += 1
  }

  if (penaltiesCreated > 0) {
    logger.info({ processed, penaltiesCreated }, "[salary] Late check processed")
  }
  return { processed, penaltiesCreated }
}

interface DailyAccrualOutcome {
  processed: number
  accrualsCreated: number
}

/**
 * Har bir SalaryConfig uchun kunlik maosh accrual yaratadi (bir kunda bir marta).
 * baseMonthlyCents / oydagi ishchi kunlar miqdori bo'yicha.
 */
export async function processDailySalaryAccrual(now: Date = new Date()): Promise<DailyAccrualOutcome> {
  const utcDayStart = startOfUtcDay(now)
  const isoWeekday = now.getUTCDay() === 0 ? 7 : now.getUTCDay()

  const configs = await prisma.salaryConfig.findMany()

  let processed = 0
  let accrualsCreated = 0

  // Joriy oy uchun ish kunlari sonini bir marta hisoblaymiz
  const year = now.getUTCFullYear()
  const month = now.getUTCMonth()
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()

  function workingDaysInMonth(workDays: unknown): number {
    let count = 0
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = new Date(Date.UTC(year, month, day))
      const iso = date.getUTCDay() === 0 ? 7 : date.getUTCDay()
      if (isWorkingDay(workDays, iso)) count += 1
    }
    return Math.max(count, 1)
  }

  for (const config of configs) {
    if (!isWorkingDay(config.workDaysJson, isoWeekday)) continue

    const existing = await prisma.salaryAdjustment.findFirst({
      where: {
        workspaceId: config.workspaceId,
        userId: config.userId,
        date: utcDayStart,
        kind: "DAILY_ACCRUAL",
      },
      select: { id: true },
    })
    if (existing) {
      processed += 1
      continue
    }

    const workingDays = workingDaysInMonth(config.workDaysJson)
    const dailyCents = config.baseMonthlyCents / BigInt(workingDays)

    if (dailyCents <= BigInt(0)) {
      processed += 1
      continue
    }

    await prisma.salaryAdjustment.create({
      data: {
        workspaceId: config.workspaceId,
        userId: config.userId,
        date: utcDayStart,
        kind: "DAILY_ACCRUAL",
        amountCents: dailyCents,
        description: "Kunlik maosh hisoblanishi",
        metadata: {
          baseMonthlyCents: config.baseMonthlyCents.toString(),
          workingDays,
        },
      },
    })

    accrualsCreated += 1
    processed += 1
  }

  if (accrualsCreated > 0) {
    logger.info({ processed, accrualsCreated }, "[salary] Daily accrual processed")
  }
  return { processed, accrualsCreated }
}
