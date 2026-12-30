/**
 * Salary background tasks — kechikish tekshiruvi va kunlik maosh accrual.
 * Worker process'da setInterval bilan chaqiriladi.
 *
 * Telegram bot integratsiyasi uchun TODO hooklari mavjud — bot token
 * va ROP chatId konfiguratsiya qilingach to'ldiriladi.
 */

import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { zonedDayKey, zonedTimeToUtc } from "@/lib/server/services/analytics/time-zone"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"

const DAY_MS = 24 * 60 * 60 * 1000
// Worker o'chiq qolgan bo'lsa, shuncha kun orqaga qarab yopilmagan kunlar to'ldiriladi
const SETTLE_LOOKBACK_DAYS = 31

interface SalaryConfigRow {
  workspaceId: string
  userId: string
  baseMonthlyCents: bigint
  workStartTime: string
  workEndTime: string
  workDaysJson: unknown
  /** Hisob boshlangan vaqt: sozlama saqlangan yoki (keyinroq bo'lsa) xodim qayta qo'shilgan payt */
  startsAt: Date
}

interface PenaltyRuleRow {
  id: string
  code: string
  label: string
  amountCents: bigint
  thresholdMinutes: number | null
}

interface AttendanceLog {
  action: string
  timestamp: Date
  metadata: unknown
}

interface AdjustmentRow {
  id: string
  workspaceId: string
  userId: string
  date: Date
  kind: string
  amountCents: bigint
  description: string
  metadata: Record<string, string | number>
}

/** SalaryAdjustment.date: workspace kalendaridagi ish kuni, UTC yarim tun ko'rinishida saqlanadi. */
export function toWorkDay(date: Date, timeZone: string): Date {
  return new Date(`${zonedDayKey(date, timeZone)}T00:00:00.000Z`)
}

/** Ish kunidagi mahalliy "HH:MM" vaqtning haqiqiy lahzasi. */
function workDayTime(day: Date, time: string, timeZone: string): Date {
  const [hour, minute] = time.split(":").map(Number)
  return zonedTimeToUtc(timeZone, day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hour, minute)
}

function minutesBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 60_000)
}

function isWorkingDay(workDaysJson: unknown, day: Date): boolean {
  const isoWeekday = day.getUTCDay() || 7
  return (Array.isArray(workDaysJson) ? workDaysJson : [1, 2, 3, 4, 5]).includes(isoWeekday)
}

function workingDaysInMonth(workDaysJson: unknown, day: Date): number {
  const year = day.getUTCFullYear()
  const month = day.getUTCMonth()
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  let count = 0
  for (let date = 1; date <= daysInMonth; date += 1) {
    if (isWorkingDay(workDaysJson, new Date(Date.UTC(year, month, date)))) count += 1
  }
  return Math.max(count, 1)
}

/** Har bir ish kuni va tur uchun yagona ID: takroriy ishga tushish ikkinchi yozuv qo'shmaydi. */
function adjustmentRow(
  config: SalaryConfigRow,
  day: Date,
  type: "ACCRUAL" | "LATE" | "ABSENT" | "EARLY_LEAVE",
  data: Pick<AdjustmentRow, "kind" | "amountCents" | "description" | "metadata">
): AdjustmentRow {
  return {
    id: `salary:${config.workspaceId}:${config.userId}:${day.toISOString().slice(0, 10)}:${type}`,
    workspaceId: config.workspaceId,
    userId: config.userId,
    date: day,
    ...data,
  }
}

function penaltyRow(
  config: SalaryConfigRow,
  day: Date,
  type: "LATE" | "ABSENT" | "EARLY_LEAVE",
  rule: PenaltyRuleRow,
  description: string,
  minutes: Record<string, number> = {}
): AdjustmentRow {
  return adjustmentRow(config, day, type, {
    kind: "PENALTY",
    amountCents: -rule.amountCents, // shtraf — manfiy
    description,
    metadata: { ruleId: rule.id, ruleCode: rule.code, ...minutes },
  })
}

/** A'zoligi o'chirilgan xodimning sozlamasi bazada qoladi — unga hisob yuritilmaydi. */
async function loadActiveConfigs(scope: { workspaceId?: string; userId?: string } = {}): Promise<SalaryConfigRow[]> {
  const configs = await prisma.salaryConfig.findMany({ where: scope })
  if (configs.length === 0) return []

  const members = await prisma.workspaceMember.findMany({
    where: { OR: configs.map(({ workspaceId, userId }) => ({ workspaceId, userId })) },
    select: { workspaceId: true, userId: true, createdAt: true },
  })
  const joinedAt = new Map(members.map((member) => [`${member.workspaceId}:${member.userId}`, member.createdAt]))
  return configs.flatMap((config) => {
    const joined = joinedAt.get(`${config.workspaceId}:${config.userId}`)
    return joined ? [{ ...config, startsAt: joined > config.updatedAt ? joined : config.updatedAt }] : []
  })
}

async function loadDayLogs(config: SalaryConfigRow, day: Date, timeZone: string): Promise<AttendanceLog[]> {
  const logs = await prisma.presenceLog.findMany({
    where: {
      workspaceId: config.workspaceId,
      userId: config.userId,
      timestamp: {
        gte: workDayTime(day, "00:00", timeZone),
        lt: workDayTime(new Date(day.getTime() + DAY_MS), "00:00", timeZone),
      },
    },
    // Avtomatik CLOCK_OUT oldingi log bilan bir vaqtda bo'lishi mumkin — id (cuid) yozilish tartibini saqlaydi
    orderBy: [{ timestamp: "asc" }, { id: "asc" }],
    select: { action: true, timestamp: true, metadata: true },
  })
  // Kechagi sessiya yarim tundan keyin tugagan bo'lsa, u (tanaffuslari bilan) bugungi kelish ham, ketish ham emas
  const workStart = workDayTime(day, config.workStartTime, timeZone)
  const firstClockIn = logs.findIndex((log) => log.action === "CLOCK_IN")
  const carriedOver = firstClockIn === -1 ? logs : logs.slice(0, firstClockIn)
  return logs.slice(carriedOver.findLastIndex((log) => log.action === "CLOCK_OUT" && log.timestamp < workStart) + 1)
}

function loadPenaltyRules(workspaceId: string): Promise<PenaltyRuleRow[]> {
  return prisma.penaltyRule.findMany({ where: { workspaceId, enabled: true } })
}

/** Kechikish kelgan vaqtga ko'ra o'lchanadi (tekshiruv vaqtiga emas); eng yuqori mos qoida olinadi. */
function buildLatePenalty(
  config: SalaryConfigRow,
  day: Date,
  timeZone: string,
  logs: AttendanceLog[],
  rules: PenaltyRuleRow[]
): AdjustmentRow | null {
  // Kunning birinchi yozuvi kelish bo'lmasa, sessiya kechadan ochiq qolgan — kelgan vaqti noma'lum
  const arrival = logs[0]
  if (arrival?.action !== "CLOCK_IN") return null

  const lateMinutes = minutesBetween(workDayTime(day, config.workStartTime, timeZone), arrival.timestamp)
  if (lateMinutes < 1) return null

  const rule = rules
    .filter((item) => item.code.startsWith("LATE_") && item.thresholdMinutes !== null && item.thresholdMinutes <= lateMinutes)
    .sort((a, b) => (b.thresholdMinutes ?? 0) - (a.thresholdMinutes ?? 0))[0]
  if (!rule) return null

  return penaltyRow(config, day, "LATE", rule, `${rule.label} (${lateMinutes} daqiqa kech)`, { lateMinutes })
}

/** Tugagan ish kuni uchun kechikish, kelmaslik va erta ketish shtraflari. */
async function buildDayPenalties(
  config: SalaryConfigRow,
  day: Date,
  timeZone: string,
  rules: PenaltyRuleRow[]
): Promise<AdjustmentRow[]> {
  if (rules.length === 0) return []
  const logs = await loadDayLogs(config, day, timeZone)

  if (logs.length === 0) {
    const rule = rules.find((item) => item.code === "ABSENT")
    if (!rule) return []
    const previous = await prisma.presenceLog.findFirst({
      where: {
        workspaceId: config.workspaceId,
        userId: config.userId,
        timestamp: { lt: workDayTime(day, config.workStartTime, timeZone) },
      },
      orderBy: [{ timestamp: "desc" }, { id: "desc" }],
      select: { action: true },
    })
    // Oldingi kundan ochiq qolgan sessiya — xodim kelmagan deb bo'lmaydi
    const absent = !previous || previous.action === "CLOCK_OUT"
    return absent ? [penaltyRow(config, day, "ABSENT", rule, rule.label)] : []
  }

  const rows: AdjustmentRow[] = []
  const late = buildLatePenalty(config, day, timeZone, logs, rules)
  if (late) rows.push(late)

  const last = logs[logs.length - 1]
  const rule = rules.find((item) => item.code === "EARLY_LEAVE")
  // Avtomatik yopilgan sessiya (brauzer yopilgan) ketgan vaqtni isbotlamaydi — faqat o'zi bosgani hisobga olinadi
  const leftByChoice = last.action === "CLOCK_OUT" && !(last.metadata as { auto?: boolean } | null)?.auto
  if (rule && leftByChoice && logs.some((log) => log.action === "CLOCK_IN")) {
    const earlyMinutes = minutesBetween(last.timestamp, workDayTime(day, config.workEndTime, timeZone))
    if (earlyMinutes >= Math.max(rule.thresholdMinutes ?? 1, 1)) {
      rows.push(
        penaltyRow(config, day, "EARLY_LEAVE", rule, `${rule.label} (${earlyMinutes} daqiqa erta)`, { earlyMinutes })
      )
    }
  }
  return rows
}

interface LatePenaltyOutcome {
  processed: number
  penaltiesCreated: number
}

/**
 * Bugun ishga kech kelganlarga shtraf yozadi (har 5 daqiqada chaqiriladi).
 * Hali kelmagan xodim kutiladi: kelsa — kechikish, umuman kelmasa — kun oxirida "kelmaslik" qoidasi.
 */
export async function processSalaryLatePenalties(now: Date = new Date()): Promise<LatePenaltyOutcome> {
  const configs = await loadActiveConfigs()
  let penaltiesCreated = 0

  for (const config of configs) {
    const timeZone = await getWorkspaceTimeZone(config.workspaceId)
    const today = toWorkDay(now, timeZone)
    // Ish vaqti o'zgargan (yoki endi kiritilgan) kuni eski jadval bilan kelgan xodim jazolanmaydi
    if (!isWorkingDay(config.workDaysJson, today) || today <= toWorkDay(config.startsAt, timeZone)) continue
    if (now <= workDayTime(today, config.workStartTime, timeZone)) continue

    const logs = await loadDayLogs(config, today, timeZone)
    if (logs.length === 0) continue

    const penalty = buildLatePenalty(config, today, timeZone, logs, await loadPenaltyRules(config.workspaceId))
    if (!penalty) continue

    const { count } = await prisma.salaryAdjustment.createMany({ data: [penalty], skipDuplicates: true })
    penaltiesCreated += count

    // TODO[telegram-bot]: ROP'ga Telegram orqali signal yuborish:
    //   notifyTelegramBot({
    //     chatId: rop.telegramChatId,
    //     text: `${user.name} bugun ${lateMinutes} daqiqa kech keldi. Shtraf: ${rule.label}`,
    //   })
    // Notification model'iga ham yoziladi — keyingi sprintda.
  }

  if (penaltiesCreated > 0) {
    logger.info({ processed: configs.length, penaltiesCreated }, "[salary] Late check processed")
  }
  return { processed: configs.length, penaltiesCreated }
}

interface DailyAccrualOutcome {
  processed: number
  accrualsCreated: number
}

/**
 * Tugagan har bir ish kunini yopadi: baseMonthlyCents / oydagi ish kunlari + shu kun shtraflari.
 * Kun bitta so'rovda yopiladi va DAILY_ACCRUAL yozuvi bor kunga qaytilmaydi, shuning uchun
 * keyin o'zgargan oylik yoki qoidalar o'tgan kunlarga ta'sir qilmaydi.
 */
export async function processDailySalaryAccrual(
  now: Date = new Date(),
  scope: { workspaceId?: string; userId?: string } = {}
): Promise<DailyAccrualOutcome> {
  const configs = await loadActiveConfigs(scope)
  let accrualsCreated = 0

  for (const config of configs) {
    const timeZone = await getWorkspaceTimeZone(config.workspaceId)
    const today = toWorkDay(now, timeZone)
    const configDay = toWorkDay(config.startsAt, timeZone)

    const days: Date[] = []
    for (let offset = SETTLE_LOOKBACK_DAYS; offset >= 1; offset -= 1) {
      const day = new Date(today.getTime() - offset * DAY_MS)
      if (day >= configDay && isWorkingDay(config.workDaysJson, day)) days.push(day)
    }
    if (days.length === 0) continue

    const settled = await prisma.salaryAdjustment.findMany({
      where: {
        workspaceId: config.workspaceId,
        userId: config.userId,
        kind: "DAILY_ACCRUAL",
        date: { gte: days[0] },
      },
      select: { date: true },
    })
    const settledDays = new Set(settled.map((row) => row.date.getTime()))
    const openDays = days.filter((day) => !settledDays.has(day.getTime()))
    if (openDays.length === 0) continue

    const rules = await loadPenaltyRules(config.workspaceId)
    const rows: AdjustmentRow[] = []
    for (const day of openDays) {
      const workingDays = workingDaysInMonth(config.workDaysJson, day)
      rows.push(
        adjustmentRow(config, day, "ACCRUAL", {
          kind: "DAILY_ACCRUAL",
          amountCents: config.baseMonthlyCents / BigInt(workingDays),
          description: "Kunlik maosh hisoblanishi",
          metadata: { baseMonthlyCents: config.baseMonthlyCents.toString(), workingDays },
        })
      )
      if (day > configDay) rows.push(...(await buildDayPenalties(config, day, timeZone, rules)))
    }

    await prisma.salaryAdjustment.createMany({ data: rows, skipDuplicates: true })
    accrualsCreated += openDays.length
  }

  if (accrualsCreated > 0) {
    logger.info({ processed: configs.length, accrualsCreated }, "[salary] Daily accrual processed")
  }
  return { processed: configs.length, accrualsCreated }
}
