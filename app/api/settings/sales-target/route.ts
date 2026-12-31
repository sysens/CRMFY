import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateWorkspaceCache } from "@/lib/server/cache"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { badRequest, conflict, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import { buildCurrencyWhere, buildWonDealWhere } from "@/lib/server/services/analytics/deal-outcome"
import { storedDateRangeToUtc, toZonedWallClock } from "@/lib/server/services/analytics/time-zone"
import { getWorkspaceDefaultCurrency, getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"
import { buildTargetChartData, fetchPersonalTargets } from "@/lib/server/services/dashboard/target-stats"

export const dynamic = "force-dynamic"

const PERIODS = ["monthly", "quarterly", "yearly", "custom"] as const

const upsertSalesTargetSchema = z.object({
  /** Tahrirlanayotgan reja: egasi va sanalari ham o'zgaradi. Berilmasa — yangi reja */
  id: z.string().trim().min(1).max(64).optional(),
  period: z.enum(PERIODS),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Sentda saqlanadi: undan kichik summa 0 ga yaxlitlanib qolardi */
  targetAmount: z.number().min(0.01).max(10_000_000_000),
  /** Xodimning shaxsiy rejasi; berilmasa — butun kompaniya rejasi */
  userId: z.string().trim().min(1).max(64).nullish(),
})

type SalesTargetPeriod = (typeof PERIODS)[number]

type SalesTargetDto = {
  id: string
  userId: string | null
  period: SalesTargetPeriod | string
  targetCents: number
  targetAmount: number
  startDate: string
  endDate: string
  createdAt: string
  updatedAt: string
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
  chartData: ReturnType<typeof buildTargetChartData>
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
  userId: string | null
  period: string
  targetCents: number
  startDate: Date
  endDate: Date
  createdAt: Date
  updatedAt: Date
}): SalesTargetDto {
  return {
    id: target.id,
    userId: target.userId,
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

async function buildOverview(
  workspaceId: string,
  target: {
    id: string
    userId: string | null
    period: string
    targetCents: number
    startDate: Date
    endDate: Date
    createdAt: Date
    updatedAt: Date
  } | null,
  timeZone: string
): Promise<SalesTargetOverview> {
  if (!target) {
    return { target: null, actualCents: 0, fulfillment: 0, chartData: [], performers: [] }
  }

  // Reja summasi workspace asosiy valyutasida — faqat shu valyutadagi bitimlar qo'shiladi
  const currency = await getWorkspaceDefaultCurrency(workspaceId)
  const targetWindow = storedDateRangeToUtc(target.startDate, target.endDate, timeZone)
  const [members, deals, personalTargets] = await Promise.all([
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
        closedAt: { gte: targetWindow.startDate, lte: targetWindow.endDate },
        AND: [buildWonDealWhere(), buildCurrencyWhere(currency)],
      },
      select: { ownerId: true, valueCents: true, closedAt: true },
    }),
    fetchPersonalTargets({
      workspaceId,
      mainTarget: target,
      baseWhere: { workspaceId, deletedAt: null },
      currency,
      timeZone,
      now: new Date(),
    }),
  ])

  const actualByOwner = new Map<string, number>()
  for (const deal of deals) {
    if (!deal.ownerId) continue
    actualByOwner.set(deal.ownerId, (actualByOwner.get(deal.ownerId) ?? 0) + deal.valueCents)
  }

  const actualCents = deals.reduce((sum, deal) => sum + deal.valueCents, 0)
  const fallbackTargetCents = Math.round(target.targetCents / Math.max(members.length, 1))
  const performers = members
    .map<SalesTargetPerformer>((member) => {
      const personal = personalTargets.get(member.userId)
      const memberTargetCents = personal?.targetCents ?? fallbackTargetCents
      const memberActualCents = actualByOwner.get(member.userId) ?? 0

      return {
        userId: member.userId,
        name: member.user.name || member.user.email,
        roleLabel: formatRoleLabel(member.role, member.customRole?.name),
        avatarUrl: member.user.avatarUrl,
        actualCents: memberActualCents,
        targetCents: memberTargetCents,
        fulfillment: personal?.fulfillment ?? (memberTargetCents > 0 ? (memberActualCents / memberTargetCents) * 100 : 0),
        sharePercent: actualCents > 0 ? (memberActualCents / actualCents) * 100 : 0,
      }
    })
    .sort((a, b) => b.actualCents - a.actualCents)

  return {
    target: toDto(target),
    actualCents,
    fulfillment: target.targetCents > 0 ? (actualCents / target.targetCents) * 100 : 0,
    chartData: buildTargetChartData({ targetCents: target.targetCents, ...targetWindow }, deals, timeZone, new Date()),
    performers,
  }
}

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  const blocked = await ensureWorkspaceManager(auth)
  if (blocked) return blocked

  const [targets, personalTargets, members, timeZone] = await Promise.all([
    prisma.salesTarget.findMany({
      where: {
        workspaceId: auth.workspace.id,
        userId: null,
      },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
      take: 24,
    }),
    prisma.salesTarget.findMany({
      where: {
        workspaceId: auth.workspace.id,
        userId: { not: null },
      },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
      take: 200,
    }),
    prisma.workspaceMember.findMany({
      where: { workspaceId: auth.workspace.id },
      select: { userId: true, user: { select: { name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    getWorkspaceTimeZone(auth.workspace.id),
  ])

  // Reja sanalari workspace kalendar kunlari sifatida saqlanadi
  const now = toZonedWallClock(new Date(), timeZone)
  const overviewTarget =
    targets.find((target) => target.startDate.getTime() <= now.getTime() && target.endDate.getTime() >= now.getTime()) ??
    targets[0] ??
    null
  const overview = await buildOverview(auth.workspace.id, overviewTarget, timeZone)

  return jsonSuccess({
    targets: [...targets, ...personalTargets].map(toDto),
    members: members.map((member) => ({ userId: member.userId, name: member.user.name || member.user.email })),
    overview,
  })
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

  const userId = parsed.data.userId ?? null
  if (userId) {
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: auth.workspace.id, userId } },
      select: { id: true },
    })
    if (!member) return badRequest("Xodim ushbu workspace a'zosi emas")
  }

  const targetCents = Math.round(parsed.data.targetAmount * 100)
  const { id, period } = parsed.data
  const existingTarget = await prisma.salesTarget.findFirst({
    where: id
      ? { id, workspaceId: auth.workspace.id }
      : { workspaceId: auth.workspace.id, userId, period, startDate, endDate },
  })
  if (id && !existingTarget) return notFound("Savdo rejasi topilmadi")

  const overlapTarget = existingTarget && !id
    ? null
    : await prisma.salesTarget.findFirst({
        where: {
          ...(id ? { id: { not: id } } : {}),
          workspaceId: auth.workspace.id,
          userId,
          startDate: { lte: endDate },
          endDate: { gte: startDate },
        },
        select: { id: true },
      })

  if (overlapTarget) {
    return conflict("Bu davr uchun savdo rejasi allaqachon mavjud")
  }

  const target = existingTarget
    ? await prisma.salesTarget.update({
        where: { id: existingTarget.id },
        data: { userId, period, startDate, endDate, targetCents },
      })
    : await prisma.salesTarget.create({
        data: {
          workspaceId: auth.workspace.id,
          userId,
          period,
          startDate,
          endDate,
          targetCents,
        },
      })

  await invalidateWorkspaceCache(auth.workspace.id)

  return jsonSuccess({ target: toDto(target) }, existingTarget ? 200 : 201)
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const blocked = await ensureWorkspaceManager(auth)
  if (blocked) return blocked

  const id = req.nextUrl.searchParams.get("id")
  if (!id) return badRequest("Savdo rejasi ID kiritilmagan")

  const { count } = await prisma.salesTarget.deleteMany({ where: { id, workspaceId: auth.workspace.id } })
  if (count === 0) return notFound("Savdo rejasi topilmadi")

  await invalidateWorkspaceCache(auth.workspace.id)

  return jsonSuccess({ success: true })
})
