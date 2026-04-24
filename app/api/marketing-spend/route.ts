/**
 * Marketing Spend CRUD API
 * GET – List spends with filtering; POST – Create new spend entry
 */
import { NextRequest } from "next/server"
import { z } from "zod"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest } from "@/lib/server/responses"

export const dynamic = "force-dynamic"

const createSchema = z.object({
  utmSource: z.string().trim().min(1).max(255),
  amountCents: z.number().int().min(0),
  currency: z.string().trim().max(10).default("USD"),
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) return forbidden("Ruxsat yo'q")
  const url = new URL(req.url)
  const workspaceId = auth.workspace.id
  const utmSource = url.searchParams.get("utmSource") || undefined

  const [spends, totals] = await Promise.all([
    prisma.marketingSpend.findMany({ where: { workspaceId, ...(utmSource ? { utmSource } : {}) }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.marketingSpend.groupBy({ by: ["utmSource"], where: { workspaceId }, _sum: { amountCents: true }, _count: true }),
  ])

  const totalSpend = totals.reduce((s, t) => s + (t._sum.amountCents ?? 0), 0) / 100
  const sourceBreakdown = totals.map(t => ({ source: t.utmSource ?? "?", amount: (t._sum.amountCents ?? 0) / 100, count: t._count })).sort((a, b) => b.amount - a.amount)

  return jsonSuccess({ spends, totalSpend, sourceBreakdown })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) return forbidden("Ruxsat yo'q")
  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return badRequest("Invalid body", parsed.error.flatten())

  const spend = await prisma.marketingSpend.create({
    data: {
      workspaceId: auth.workspace.id,
      utmSource: parsed.data.utmSource,
      amountCents: parsed.data.amountCents,
      currency: parsed.data.currency,
      periodStart: new Date(parsed.data.periodStart),
      periodEnd: new Date(parsed.data.periodEnd),
    },
  })
  return jsonSuccess({ spend })
})
