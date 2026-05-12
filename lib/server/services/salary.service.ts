/**
 * Salary service — har bir hodimning kunlik/oylik maoshini real-time
 * hisoblaydi. Manbaalar:
 *   - SalaryConfig (base monthly, ish vaqti)
 *   - SalaryAdjustment (penalty / commission / bonus / daily accrual)
 *   - PresenceLog (kech kelganligini aniqlash uchun)
 *
 * Bu yerda DB'ga yozish yo'q — faqat read-only summa hisoblaymiz.
 * Daily accrual va penalty yozish workers/jobs/salary-daily-accrual.ts
 * va workers/jobs/salary-attendance-check.ts ga tegishli.
 */

import { prisma } from "@/lib/server/db"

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

function startOfMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

function startOfDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
}

function bigIntToNumber(value: bigint | number): number {
  return typeof value === "bigint" ? Number(value) : value
}

export async function getSalarySnapshot(params: {
  workspaceId: string
  userId: string
  now?: Date
}): Promise<SalarySnapshot> {
  const now = params.now ?? new Date()
  const monthStart = startOfMonth(now)
  const dayStart = startOfDay(now)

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
  }> = [
    { code: "LATE_5MIN", label: "5+ daqiqa kech kelish", amountCents: BigInt(20_000_00), thresholdMinutes: 5 },
    { code: "LATE_15MIN", label: "15+ daqiqa kech kelish", amountCents: BigInt(50_000_00), thresholdMinutes: 15 },
    { code: "LATE_30MIN", label: "30+ daqiqa kech kelish", amountCents: BigInt(100_000_00), thresholdMinutes: 30 },
    { code: "ABSENT", label: "Ishga kelmaslik", amountCents: BigInt(500_000_00), thresholdMinutes: null },
    { code: "EARLY_LEAVE", label: "Erta ketish", amountCents: BigInt(50_000_00), thresholdMinutes: null },
  ]

  await prisma.penaltyRule.createMany({
    data: defaults.map((rule) => ({
      ...rule,
      workspaceId,
      enabled: true,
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
