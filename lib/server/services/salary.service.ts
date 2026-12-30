/**
 * Salary service — har bir xodimning kunlik/oylik maoshini real-time
 * hisoblaydi. Manbaalar:
 *   - SalaryConfig (base monthly, ish vaqti)
 *   - SalaryAdjustment (penalty / commission / bonus / daily accrual)
 *   - PresenceLog (kech kelganligini aniqlash uchun)
 *
 * SalaryAdjustment yozuvlarini (daily accrual va penalty) salary-tasks.ts yaratadi.
 */

import { prisma } from "@/lib/server/db"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"
import { processDailySalaryAccrual, toWorkDay } from "@/lib/server/services/salary-tasks"

export interface PenaltyRulePayload {
  id: string
  code: string
  label: string
  amountCents: number
  thresholdMinutes: number | null
  enabled: boolean
}

export interface SalaryAdjustmentPayload {
  id: string
  date: string
  kind: string
  amountCents: number
  description: string
}

export interface SalarySnapshot {
  /** false — xodimga oylik belgilanmagan, dashboard kartasi ko'rsatilmaydi */
  configured: boolean
  currency: string
  baseMonthlyCents: number
  accruedDailyCents: number
  totalPenaltiesCents: number
  totalCommissionsCents: number
  totalBonusesCents: number
  netCurrentCents: number
  todayAdjustments: SalaryAdjustmentPayload[]
  recentAdjustments: SalaryAdjustmentPayload[]
  workStartTime: string
  workEndTime: string
}

function bigIntToNumber(value: bigint | number): number {
  return typeof value === "bigint" ? Number(value) : value
}

export async function getSalarySnapshot(params: {
  workspaceId: string
  userId: string
  now?: Date
}): Promise<SalarySnapshot> {
  const dayStart = toWorkDay(params.now ?? new Date(), await getWorkspaceTimeZone(params.workspaceId))
  const monthStart = new Date(Date.UTC(dayStart.getUTCFullYear(), dayStart.getUTCMonth(), 1))

  const [config, monthAdjustments, todayAdjustments] = await Promise.all([
    prisma.salaryConfig.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: params.workspaceId,
          userId: params.userId,
        },
      },
    }),
    prisma.salaryAdjustment.findMany({
      where: {
        workspaceId: params.workspaceId,
        userId: params.userId,
        date: { gte: monthStart },
      },
      orderBy: { date: "desc" },
    }),
    prisma.salaryAdjustment.findMany({
      where: {
        workspaceId: params.workspaceId,
        userId: params.userId,
        date: { gte: dayStart },
      },
      orderBy: { createdAt: "desc" },
    }),
  ])

  const baseMonthlyCents = config ? bigIntToNumber(config.baseMonthlyCents) : 0

  let accruedDailyCents = 0
  let totalPenaltiesCents = 0
  let totalCommissionsCents = 0
  let totalBonusesCents = 0

  for (const adj of monthAdjustments) {
    const amount = bigIntToNumber(adj.amountCents)
    switch (adj.kind) {
      case "DAILY_ACCRUAL":
        accruedDailyCents += amount
        break
      case "PENALTY":
        totalPenaltiesCents += amount
        break
      case "COMMISSION":
        totalCommissionsCents += amount
        break
      case "BONUS":
      case "MANUAL":
        totalBonusesCents += amount
        break
      default:
        break
    }
  }

  const netCurrentCents =
    accruedDailyCents + totalCommissionsCents + totalBonusesCents + totalPenaltiesCents

  return {
    configured: Boolean(config),
    currency: config?.currency ?? "UZS",
    baseMonthlyCents,
    accruedDailyCents,
    totalPenaltiesCents,
    totalCommissionsCents,
    totalBonusesCents,
    netCurrentCents,
    todayAdjustments: todayAdjustments.map(adjustmentToPayload),
    recentAdjustments: monthAdjustments.slice(0, 20).map(adjustmentToPayload),
    workStartTime: config?.workStartTime ?? "09:00",
    workEndTime: config?.workEndTime ?? "18:00",
  }
}

function adjustmentToPayload(adj: {
  id: string
  date: Date
  kind: string
  amountCents: bigint
  description: string
}): SalaryAdjustmentPayload {
  return {
    id: adj.id,
    date: adj.date.toISOString(),
    kind: adj.kind,
    amountCents: bigIntToNumber(adj.amountCents),
    description: adj.description,
  }
}

export interface SalaryConfigPayload {
  baseMonthlyCents: number
  workStartTime: string
  workEndTime: string
  /** ISO hafta kunlari: 1 — dushanba, 7 — yakshanba */
  workDays: number[]
}

export interface SalaryMemberPayload {
  userId: string
  name: string
  config: SalaryConfigPayload | null
}

function configToPayload(config: {
  baseMonthlyCents: bigint
  workStartTime: string
  workEndTime: string
  workDaysJson: unknown
}): SalaryConfigPayload {
  return {
    baseMonthlyCents: bigIntToNumber(config.baseMonthlyCents),
    workStartTime: config.workStartTime,
    workEndTime: config.workEndTime,
    workDays: Array.isArray(config.workDaysJson) ? config.workDaysJson : [1, 2, 3, 4, 5],
  }
}

export async function listSalaryConfigs(workspaceId: string): Promise<SalaryMemberPayload[]> {
  const [members, configs] = await Promise.all([
    prisma.workspaceMember.findMany({
      where: { workspaceId },
      select: { userId: true, user: { select: { name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.salaryConfig.findMany({ where: { workspaceId } }),
  ])
  const configByUser = new Map(configs.map((config) => [config.userId, configToPayload(config)]))

  return members.map((member) => ({
    userId: member.userId,
    name: member.user.name || member.user.email,
    config: configByUser.get(member.userId) ?? null,
  }))
}

/** Xodim workspace a'zosi bo'lmasa null qaytaradi. */
export async function upsertSalaryConfig(
  params: { workspaceId: string; userId: string } & SalaryConfigPayload
): Promise<SalaryConfigPayload | null> {
  const key = { workspaceId: params.workspaceId, userId: params.userId }
  const member = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: key }, select: { id: true } })
  if (!member) return null

  // O'tgan kunlar eski shartlar bilan yopiladi — yangi oylik va jadval bugundan kuchga kiradi
  await processDailySalaryAccrual(new Date(), key)

  // Valyuta doim UZS (ustun standarti): shtraf summalari so'mda kiritiladi va shu hisobdan ayriladi
  const data = {
    baseMonthlyCents: BigInt(params.baseMonthlyCents),
    workStartTime: params.workStartTime,
    workEndTime: params.workEndTime,
    workDaysJson: params.workDays,
  }
  const config = await prisma.salaryConfig.upsert({
    where: { workspaceId_userId: key },
    update: data,
    create: { ...key, ...data },
  })
  return configToPayload(config)
}

export async function deleteSalaryConfig(workspaceId: string, userId: string): Promise<boolean> {
  // Worker hali yopib ulgurmagan ish kunlari sozlama bilan birga yo'qolmasin
  await processDailySalaryAccrual(new Date(), { workspaceId, userId })
  const { count } = await prisma.salaryConfig.deleteMany({ where: { workspaceId, userId } })
  return count > 0
}

/**
 * Workspace bo'yicha barcha PenaltyRule'larni qaytaradi. Hech qaysisi
 * yo'q bo'lsa, default to'plamni avtomatik yaratadi.
 */
export async function getPenaltyRules(workspaceId: string): Promise<PenaltyRulePayload[]> {
  const existing = await prisma.penaltyRule.findMany({
    where: { workspaceId },
    orderBy: [{ thresholdMinutes: "asc" }, { code: "asc" }],
  })

  if (existing.length > 0) {
    return existing.map((rule) => ({
      id: rule.id,
      code: rule.code,
      label: rule.label,
      amountCents: bigIntToNumber(rule.amountCents),
      thresholdMinutes: rule.thresholdMinutes,
      enabled: rule.enabled,
    }))
  }

  // Default penalty preset — birinchi marta yaratiladi
  const defaults: Array<{
    code: string
    label: string
    amountCents: bigint
    thresholdMinutes: number | null
    enabled: boolean
  }> = [
    { code: "LATE_5MIN", label: "5+ daqiqa kech kelish", amountCents: BigInt(2_000_000), thresholdMinutes: 5, enabled: true },
    { code: "LATE_15MIN", label: "15+ daqiqa kech kelish", amountCents: BigInt(5_000_000), thresholdMinutes: 15, enabled: true },
    { code: "LATE_30MIN", label: "30+ daqiqa kech kelish", amountCents: BigInt(10_000_000), thresholdMinutes: 30, enabled: true },
    // Bayram va ta'til kunlari tizimga noma'lum — bu ikkisini administrator ongli ravishda yoqadi
    { code: "ABSENT", label: "Ishga kelmaslik", amountCents: BigInt(50_000_000), thresholdMinutes: null, enabled: false },
    { code: "EARLY_LEAVE", label: "Erta ketish", amountCents: BigInt(5_000_000), thresholdMinutes: null, enabled: false },
  ]

  await prisma.penaltyRule.createMany({
    data: defaults.map((rule) => ({
      ...rule,
      workspaceId,
    })),
    skipDuplicates: true,
  })

  const seeded = await prisma.penaltyRule.findMany({
    where: { workspaceId },
    orderBy: [{ thresholdMinutes: "asc" }, { code: "asc" }],
  })

  return seeded.map((rule) => ({
    id: rule.id,
    code: rule.code,
    label: rule.label,
    amountCents: bigIntToNumber(rule.amountCents),
    thresholdMinutes: rule.thresholdMinutes,
    enabled: rule.enabled,
  }))
}

export async function upsertPenaltyRule(params: {
  workspaceId: string
  code: string
  label: string
  amountCents: number
  thresholdMinutes: number | null
  enabled: boolean
}): Promise<PenaltyRulePayload> {
  const row = await prisma.penaltyRule.upsert({
    where: {
      workspaceId_code: {
        workspaceId: params.workspaceId,
        code: params.code,
      },
    },
    update: {
      label: params.label,
      amountCents: BigInt(params.amountCents),
      thresholdMinutes: params.thresholdMinutes,
      enabled: params.enabled,
    },
    create: {
      workspaceId: params.workspaceId,
      code: params.code,
      label: params.label,
      amountCents: BigInt(params.amountCents),
      thresholdMinutes: params.thresholdMinutes,
      enabled: params.enabled,
    },
  })
  return {
    id: row.id,
    code: row.code,
    label: row.label,
    amountCents: bigIntToNumber(row.amountCents),
    thresholdMinutes: row.thresholdMinutes,
    enabled: row.enabled,
  }
}
