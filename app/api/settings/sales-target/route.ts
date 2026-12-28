import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateWorkspaceCache } from "@/lib/server/cache"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { badRequest, conflict, forbidden, jsonSuccess } from "@/lib/server/responses"
import { buildCurrencyWhere, buildWonDealWhere } from "@/lib/server/services/analytics/deal-outcome"
import { getWorkspaceDefaultCurrency } from "@/lib/server/services/analytics/workspace-time-zone"

export const dynamic = "force-dynamic"

const PERIODS = ["monthly", "quarterly", "yearly", "custom"] as const

const upsertSalesTargetSchema = z.object({
  period: z.enum(PERIODS),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  targetAmount: z.number().positive().max(10_000_000_000),
})

type SalesTargetPeriod = (typeof PERIODS)[number]

type SalesTargetDto = {
  id: string
  period: SalesTargetPeriod | string
  targetCents: number
  targetAmount: number
  startDate: string
  endDate: string
  createdAt: string
  updatedAt: string
}

type SalesTargetChartPoint = {
  date: string
  actual: number
  target: number
}

type SalesTargetPerformer = {
  userId: string
  name: string
  roleLabel: string
  avatarUrl: string | null
  actualCents: number
  targetCents: number
  fulfillment: number
  sharePercent: number
}

type SalesTargetOverview = {
  target: SalesTargetDto | null
  actualCents: number
  fulfillment: number
  chartData: SalesTargetChartPoint[]
  performers: SalesTargetPerformer[]
}

/**
 * Savdo rejasi workspace darajasidagi sozlama: workspace admini yoki
 * workspace:manage huquqi bor xodim boshqaradi (platforma super-admini emas).
 */
async function ensureWorkspaceManager(auth: AuthenticatedContext) {
  if (auth.member.role === "admin" || auth.user.isAdmin) return null
  if (await hasPermissionForAuth(auth, "workspace:manage")) return null
  return forbidden("Savdo rejasini faqat workspace administratori boshqarishi mumkin")
}

function parseDateOnly(value: string, boundary: "start" | "end"): Date | null {
  const [yearText, monthText, dayText] = value.split("-")
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null
  }

  const date =
    boundary === "start"
      ? new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0))
      : new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999))

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }

  return date
}

function toDateInputValue(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function toDto(target: {
  id: string
  period: string
  targetCents: number
  startDate: Date
  endDate: Date
  createdAt: Date
  updatedAt: Date
}): SalesTargetDto {
  return {
    id: target.id,
    period: target.period,
    targetCents: target.targetCents,
    targetAmount: target.targetCents / 100,
    startDate: toDateInputValue(target.startDate),
    endDate: toDateInputValue(target.endDate),
    createdAt: target.createdAt.toISOString(),
    updatedAt: target.updatedAt.toISOString(),
  }
}

function formatRoleLabel(role: string, customRoleName?: string | null): string {
  if (customRoleName) return customRoleName
  return role === "admin" ? "Admin" : "Xodim"
}

function buildChartData(
  target: { targetCents: number; startDate: Date; endDate: Date },
  deals: { valueCents: number; closedAt: Date | null }[]
): SalesTargetChartPoint[] {
  const sortedDeals = [...deals]
    .filter((deal): deal is { valueCents: number; closedAt: Date } => deal.closedAt instanceof Date)
    .sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime())

  const pointCount = 6
  const startTime = target.startDate.getTime()
  const endTime = target.endDate.getTime()
  const duration = Math.max(1, endTime - startTime)
  let dealIndex = 0
  let runningActualCents = 0

  return Array.from({ length: pointCount }, (_, index) => {
    const ratio = index / (pointCount - 1)
    const pointTime = startTime + duration * ratio

    while (dealIndex < sortedDeals.length && sortedDeals[dealIndex].closedAt.getTime() <= pointTime) {
      runningActualCents += sortedDeals[dealIndex].valueCents
      dealIndex += 1
    }

    return {
      date: new Date(pointTime).toISOString(),
      actual: Math.round(runningActualCents / 100),
      target: Math.round((target.targetCents * ratio) / 100),
    }
  })
}

async function buildOverview(
  workspaceId: string,
  target: {
    id: string
    period: string
    targetCents: number
    startDate: Date
    endDate: Date
    createdAt: Date
    updatedAt: Date
  } | null
): Promise<SalesTargetOverview> {
  if (!target) {
    return { target: null, actualCents: 0, fulfillment: 0, chartData: [], performers: [] }
  }

  // Reja summasi workspace asosiy valyutasida — faqat shu valyutadagi bitimlar qo'shiladi
  const currency = await getWorkspaceDefaultCurrency(workspaceId)
  const [members, deals, userTargets] = await Promise.all([
    prisma.workspaceMember.findMany({
      where: { workspaceId },
      select: {
        userId: true,
        role: true,
        customRole: { select: { name: true } },
        user: { select: { name: true, email: true, avatarUrl: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.deal.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        closedAt: { gte: target.startDate, lte: target.endDate },
        AND: [buildWonDealWhere(), buildCurrencyWhere(currency)],
      },
      select: { ownerId: true, valueCents: true, closedAt: true },
    }),
    prisma.salesTarget.findMany({
      where: {
        workspaceId,
        userId: { not: null },
        startDate: { lte: target.endDate },
        endDate: { gte: target.startDate },
      },
      orderBy: { createdAt: "desc" },
      select: { userId: true, targetCents: true },
    }),
  ])

  const actualByOwner = new Map<string, number>()
  for (const deal of deals) {
    if (!deal.ownerId) continue
    actualByOwner.set(deal.ownerId, (actualByOwner.get(deal.ownerId) ?? 0) + deal.valueCents)
  }

  const userTargetById = new Map<string, number>()
  for (const userTarget of userTargets) {
    if (userTarget.userId && !userTargetById.has(userTarget.userId)) {
      userTargetById.set(userTarget.userId, userTarget.targetCents)
    }
  }

  const actualCents = deals.reduce((sum, deal) => sum + deal.valueCents, 0)
  const fallbackTargetCents = Math.round(target.targetCents / Math.max(members.length, 1))
  const performers = members
    .map<SalesTargetPerformer>((member) => {
      const memberTargetCents = userTargetById.get(member.userId) ?? fallbackTargetCents
      const memberActualCents = actualByOwner.get(member.userId) ?? 0

      return {
        userId: member.userId,
        name: member.user.name || member.user.email,
        roleLabel: formatRoleLabel(member.role, member.customRole?.name),
        avatarUrl: member.user.avatarUrl,
        actualCents: memberActualCents,
        targetCents: memberTargetCents,
        fulfillment: memberTargetCents > 0 ? (memberActualCents / memberTargetCents) * 100 : 0,
        sharePercent: actualCents > 0 ? (memberActualCents / actualCents) * 100 : 0,
      }
    })
    .sort((a, b) => b.actualCents - a.actualCents)

  return {
    target: toDto(target),
    actualCents,
    fulfillment: target.targetCents > 0 ? (actualCents / target.targetCents) * 100 : 0,
    chartData: buildChartData(target, deals),
    performers,
  }
}

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  const blocked = await ensureWorkspaceManager(auth)
  if (blocked) return blocked

  const targets = await prisma.salesTarget.findMany({
    where: {
      workspaceId: auth.workspace.id,
      userId: null,
    },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    take: 24,
  })

  const now = new Date()
  const overviewTarget =
    targets.find((target) => target.startDate.getTime() <= now.getTime() && target.endDate.getTime() >= now.getTime()) ??
    targets[0] ??
    null
  const overview = await buildOverview(auth.workspace.id, overviewTarget)

  return jsonSuccess({ targets: targets.map(toDto), overview })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const blocked = await ensureWorkspaceManager(auth)
  if (blocked) return blocked

  const parsed = upsertSalesTargetSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Savdo rejasi ma'lumotlari noto'g'ri", parsed.error.flatten())
  }

  const startDate = parseDateOnly(parsed.data.startDate, "start")
  const endDate = parseDateOnly(parsed.data.endDate, "end")

  if (!startDate || !endDate) {
    return badRequest("Sana formati noto'g'ri")
  }

  if (endDate.getTime() < startDate.getTime()) {
    return badRequest("Tugash sanasi boshlanish sanasidan oldin bo'lishi mumkin emas")
  }

  const targetCents = Math.round(parsed.data.targetAmount * 100)
  const exactTarget = await prisma.salesTarget.findFirst({
    where: {
      workspaceId: auth.workspace.id,
      userId: null,
      period: parsed.data.period,
      startDate,
      endDate,
    },
  })

  const overlapTarget = exactTarget
    ? null
    : await prisma.salesTarget.findFirst({
        where: {
          workspaceId: auth.workspace.id,
          userId: null,
          startDate: { lte: endDate },
          endDate: { gte: startDate },
        },
        select: { id: true },
      })

  if (overlapTarget) {
    return conflict("Bu davr uchun savdo rejasi allaqachon mavjud")
  }

  const target = exactTarget
    ? await prisma.salesTarget.update({
        where: { id: exactTarget.id },
        data: { targetCents },
      })
    : await prisma.salesTarget.create({
        data: {
          workspaceId: auth.workspace.id,
          userId: null,
          period: parsed.data.period,
          startDate,
          endDate,
          targetCents,
        },
      })

  await invalidateWorkspaceCache(auth.workspace.id)

  return jsonSuccess({ target: toDto(target) }, exactTarget ? 200 : 201)
})
