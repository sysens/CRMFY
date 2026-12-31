import { prisma } from "@/lib/server/db"
import { buildCurrencyWhere, buildWonDealWhere } from "@/lib/server/services/analytics/deal-outcome"
import { storedDateRangeToUtc, toZonedWallClock, zonedDayKey } from "@/lib/server/services/analytics/time-zone"
import { type DealWhereClause, type TargetStats } from "./types"

export interface TargetStatsInput {
  workspaceId: string
  period: string
  start: Date
  end: Date
  now: Date
  periodWonValueCents: number
  /** Dashboard bitim filtri (cheklangan foydalanuvchi uchun ownerId = o'zi) */
  baseWhere: DealWhereClause
  /** Tanlangan filial: shu filial xodimlari natijasi nol bo'lsa ham ko'rinadi */
  branchIdFilter?: string
  /** Maqsadlar workspace asosiy valyutasida — haqiqiy summa ham shu valyutada hisoblanadi */
  currency: string
  /** Reja sanalari shu mintaqaning kalendar kunlari */
  timeZone: string
  userId: string
  /** deals:view_all — kompaniya maqsadi va barcha xodimlar natijalari */
  canViewAllDeals: boolean
}

function buildTargetWindowWhere(period: string, start: Date, end: Date, now: Date) {
  return period !== "all"
    ? {
        OR: [
          { startDate: { lte: end }, endDate: { gte: start } },
          { startDate: { lte: now }, endDate: { gte: now } },
        ],
      }
    : {
        startDate: { lte: now },
        endDate: { gte: now },
      }
}

/** Bugunni o'z ichiga olgan davrda — joriy reja, aks holda davrga eng ko'p mos kelgani (teng bo'lsa keyingisi) */
function pickTarget<T extends { startDate: Date; endDate: Date }>(
  targets: T[],
  window: { start: Date; end: Date; now: Date; includesNow: boolean }
): T | null {
  const overlapMs = (target: T) =>
    Math.min(target.endDate.getTime(), window.end.getTime()) - Math.max(target.startDate.getTime(), window.start.getTime())
  const current = targets.find((target) => target.startDate <= window.now && target.endDate >= window.now)
  if (current && window.includesNow) return current

  return (
    [...targets].sort((a, b) => overlapMs(b) - overlapMs(a) || b.startDate.getTime() - a.startDate.getTime())[0] ?? null
  )
}

function sumByOwner(deals: { ownerId: string | null; valueCents: number }[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const deal of deals) {
    if (deal.ownerId) totals.set(deal.ownerId, (totals.get(deal.ownerId) ?? 0) + deal.valueCents)
  }
  return totals
}

export interface PersonalTargetResult {
  targetCents: number
  fulfillment: number
  /** Faqat shaxsiy reja davri asosiy rejanikidan farq qilsa */
  period?: string
}

/** Shaxsiy reja o'z davridagi savdo bilan solishtiriladi: yillik reja asosiy (oylik) reja davridagi savdoga bo'linmaydi */
export async function fetchPersonalTargets(input: {
  workspaceId: string
  mainTarget: { startDate: Date; endDate: Date }
  baseWhere: DealWhereClause
  currency: string
  timeZone: string
  now: Date
  /** Berilsa — faqat shu xodimning rejasi */
  userId?: string
}): Promise<Map<string, PersonalTargetResult>> {
  const { workspaceId, mainTarget, baseWhere, currency, timeZone, now, userId } = input
  const targets = await prisma.salesTarget.findMany({
    where: {
      workspaceId,
      userId: userId ?? { not: null },
      startDate: { lte: mainTarget.endDate },
      endDate: { gte: mainTarget.startDate },
    },
    orderBy: { createdAt: "desc" },
    select: { userId: true, period: true, targetCents: true, startDate: true, endDate: true },
  })

  const localNow = toZonedWallClock(now, timeZone)
  const window = {
    start: mainTarget.startDate,
    end: mainTarget.endDate,
    now: localNow,
    includesNow: mainTarget.startDate <= localNow && mainTarget.endDate >= localNow,
  }
  const picked = [...new Set(targets.map((target) => target.userId))].flatMap((ownerId) => {
    const target = pickTarget(targets.filter((item) => item.userId === ownerId), window)
    return ownerId && target ? [{ ...target, ownerId }] : []
  })
  if (picked.length === 0) return new Map()

  const deals = await prisma.deal.findMany({
    where: {
      ...baseWhere,
      AND: [
        buildWonDealWhere(),
        buildCurrencyWhere(currency),
        {
          OR: picked.map(({ ownerId, startDate, endDate }) => {
            const range = storedDateRangeToUtc(startDate, endDate, timeZone)
            return { ownerId, closedAt: { gte: range.startDate, lte: range.endDate } }
          }),
        },
      ],
    },
    select: { ownerId: true, valueCents: true },
  })
  const actualByOwner = sumByOwner(deals)

  return new Map(
    picked.map(({ ownerId, period, targetCents, startDate, endDate }) => {
      const samePeriod =
        startDate.getTime() === mainTarget.startDate.getTime() && endDate.getTime() === mainTarget.endDate.getTime()
      return [
        ownerId,
        {
          targetCents,
          fulfillment: targetCents > 0 ? ((actualByOwner.get(ownerId) ?? 0) / targetCents) * 100 : 0,
          ...(samePeriod ? {} : { period }),
        },
      ]
    })
  )
}

export async function fetchTargetStats(input: TargetStatsInput): Promise<TargetStats | null> {
  const { workspaceId, period, start, end, now, periodWonValueCents, baseWhere, branchIdFilter, currency, timeZone, userId, canViewAllDeals } = input
  const window = {
    start: toZonedWallClock(start, timeZone),
    // Davr oxiri eksklyuziv bo'lishi mumkin (kecha, o'tgan oy) — keyingi kundan boshlanadigan reja tushmasin
    end: toZonedWallClock(new Date(end.getTime() - 1), timeZone),
    now: toZonedWallClock(now, timeZone),
    includesNow: start <= now && end >= now,
  }

  // Kompaniya maqsadi — userId bo'lmagan yozuv; cheklangan foydalanuvchi uchun yana o'z maqsadi
  const candidates = await prisma.salesTarget.findMany({
    where: {
      workspaceId,
      AND: [
        canViewAllDeals ? { userId: null } : { OR: [{ userId: null }, { userId }] },
        buildTargetWindowWhere(period, window.start, window.end, window.now),
      ],
    },
    orderBy: { createdAt: "desc" },
  })
  // Tanlangan davr rejasi topilsa, joriy reja aralashmaydi — u faqat zaxira (sanasi kartada ko'rinadi)
  const inPeriod = candidates.filter((target) => target.startDate <= window.end && target.endDate >= window.start)
  const targets = inPeriod.length > 0 ? inPeriod : candidates
  const companyTarget = pickTarget(targets.filter((target) => target.userId === null), window)
  const personalTarget = pickTarget(targets.filter((target) => target.userId !== null), window)

  const target = personalTarget ?? companyTarget
  if (!target) return null

  const targetWindow = storedDateRangeToUtc(target.startDate, target.endDate, timeZone)
  const scopedWonWhere: DealWhereClause = {
    ...baseWhere,
    closedAt: { gte: targetWindow.startDate, lte: targetWindow.endDate },
    AND: [buildWonDealWhere(), buildCurrencyWhere(currency)],
  }

  const [members, deals, personalTargets, workspaceMemberCount] = await Promise.all([
    prisma.workspaceMember.findMany({
      where: { workspaceId, ...(canViewAllDeals ? {} : { userId }) },
      select: {
        userId: true,
        branchId: true,
        role: true,
        customRole: { select: { name: true } },
        user: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.deal.findMany({
      where: scopedWonWhere,
      select: { ownerId: true, valueCents: true, closedAt: true },
    }),
    fetchPersonalTargets({
      workspaceId,
      mainTarget: target,
      baseWhere,
      currency,
      timeZone,
      now,
      userId: canViewAllDeals ? undefined : userId,
    }),
    // Kompaniya maqsadini xodimlarga teng taqsimlash uchun umumiy xodimlar soni
    canViewAllDeals ? Promise.resolve<number | null>(null) : prisma.workspaceMember.count({ where: { workspaceId } }),
  ])

  const actualByOwner = sumByOwner(deals)
  const targetActualCents = deals.reduce((sum, deal) => sum + deal.valueCents, 0)
  const shareDenominatorCents = targetActualCents > 0 ? targetActualCents : periodWonValueCents

  const memberCountForSplit = workspaceMemberCount ?? members.length
  const fallbackTargetCents = companyTarget
    ? Math.round(companyTarget.targetCents / Math.max(memberCountForSplit, 1))
    : 0
  const performers = members
    .filter((member) => !branchIdFilter || member.branchId === branchIdFilter || actualByOwner.has(member.userId))
    .map((member) => {
      const personal = personalTargets.get(member.userId)
      const memberTargetCents = personal?.targetCents ?? fallbackTargetCents
      const memberActualCents = actualByOwner.get(member.userId) ?? 0

      return {
        userId: member.userId,
        name: member.user.name || member.user.email,
        roleLabel: member.customRole?.name || (member.role === "admin" ? "Admin" : "Xodim"),
        actualCents: memberActualCents,
        targetCents: memberTargetCents,
        fulfillment: personal?.fulfillment ?? (memberTargetCents > 0 ? (memberActualCents / memberTargetCents) * 100 : 0),
        sharePercent: shareDenominatorCents > 0 ? (memberActualCents / shareDenominatorCents) * 100 : 0,
        targetPeriod: personal?.period,
      }
    })
    .sort((a, b) => b.actualCents - a.actualCents)

  // Cheklangan foydalanuvchi uchun maqsad: shaxsiy maqsad yoki kompaniya maqsadining ulushi
  const effectiveTargetCents = canViewAllDeals
    ? target.targetCents
    : personalTarget?.targetCents ?? fallbackTargetCents

  if (effectiveTargetCents <= 0 && !canViewAllDeals) return null

  return {
    targetCents: effectiveTargetCents,
    actualCents: targetActualCents,
    fulfillment: effectiveTargetCents > 0 ? (targetActualCents / effectiveTargetCents) * 100 : 0,
    period: target.period,
    startDate: target.startDate.toISOString().slice(0, 10),
    endDate: target.endDate.toISOString().slice(0, 10),
    chartData: buildTargetChartData({ targetCents: effectiveTargetCents, ...targetWindow }, deals, timeZone, now),
    performers,
  }
}

/** Haqiqiy natija chizig'i bugun tugaydi: hali kelmagan kunlarda `actual` — null */
export function buildTargetChartData(
  target: { targetCents: number; startDate: Date; endDate: Date },
  deals: { valueCents: number; closedAt: Date | null }[],
  timeZone: string,
  now: Date
): { date: string; actual: number | null; target: number }[] {
  const sortedDeals = deals
    .filter((deal): deal is { valueCents: number; closedAt: Date } => deal.closedAt instanceof Date)
    .sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime())
  const pointCount = 6
  const startTime = target.startDate.getTime()
  const duration = Math.max(1, target.endDate.getTime() - startTime)
  const nowTime = now.getTime()
  const today = zonedDayKey(now, timeZone)
  const points = Array.from({ length: pointCount }, (_, index) => {
    const time = startTime + (duration * index) / (pointCount - 1)
    return { time, date: zonedDayKey(new Date(time), timeZone) }
  })
  if (nowTime > startTime && nowTime < startTime + duration && !points.some((point) => point.date === today)) {
    points.push({ time: nowTime, date: today })
    points.sort((a, b) => a.time - b.time)
  }
  let dealIndex = 0
  let runningActualCents = 0

  return points.map(({ time, date }) => {
    const countedUntil = date === today ? Math.max(time, nowTime) : time
    while (dealIndex < sortedDeals.length && sortedDeals[dealIndex].closedAt.getTime() <= countedUntil) {
      runningActualCents += sortedDeals[dealIndex].valueCents
      dealIndex += 1
    }

    return {
      date,
      actual: date > today ? null : Math.round(runningActualCents / 100),
      target: Math.round((target.targetCents * (time - startTime)) / duration / 100),
    }
  })
}
