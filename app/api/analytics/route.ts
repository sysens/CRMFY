import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  if (!auth.workspace) return NextResponse.json({ error: "Workspace not found" }, { status: 400 })
  const workspaceId = auth.workspace.id

  // 1. Funnel Analytics (Stages and conversion)
  const pipelines = await prisma.pipeline.findMany({
    where: { workspaceId, deletedAt: null },
    include: {
      stages: {
        where: { deletedAt: null },
        orderBy: { order: "asc" },
        include: {
          _count: {
            select: { deals: { where: { deletedAt: null, isUnsorted: false } } },
          },
        },
      },
    },
  })

  const funnel = pipelines.map((p) => ({
    id: p.id,
    name: p.name,
    stages: p.stages.map((s, index) => {
      const count = s._count.deals
      const prevCount = index > 0 ? p.stages[index - 1]._count.deals : count
      const conversion = prevCount > 0 ? (count / prevCount) * 100 : 0
      return {
        id: s.id,
        name: s.name,
        count,
        conversion: Math.round(conversion * 100) / 100,
      }
    }),
  }))

  // 2. Manager Efficiency
  const managers = await prisma.user.findMany({
    where: {
      memberships: { some: { workspaceId } },
    },
    include: {
      ownedDeals: {
        where: { workspaceId, deletedAt: null },
      },
    },
  })

  const efficiency = managers.map((m) => {
    const totalDeals = m.ownedDeals.length
    const wonDeals = m.ownedDeals.filter((d) => d.status === "won").length
    const totalRevenue = m.ownedDeals
      .filter((d) => d.status === "won")
      .reduce((sum, d) => sum + d.valueCents, 0)

    return {
      id: m.id,
      name: m.name ?? m.email,
      totalDeals,
      wonDeals,
      winRate: totalDeals > 0 ? Math.round((wonDeals / totalDeals) * 100) : 0,
      totalRevenue: totalRevenue / 100,
    }
  })

  // 3. Sales Forecasting (Simple weighted forecast)
  // Define probabilities based on stage names (AmoCRM style)
  const probabilities: Record<string, number> = {
    "New": 10,
    "Contacted": 20,
    "Qualified": 40,
    "Proposal": 60,
    "Negotiation": 80,
    "Closed Won": 100,
    "Closed Lost": 0,
  }

  const deals = await prisma.deal.findMany({
    where: { workspaceId, deletedAt: null, isUnsorted: false, status: "open" },
    include: { stage: true },
  })

  let forecastedRevenue = 0
  deals.forEach((d) => {
    const prob = probabilities[d.stage.name] ?? 30 // Default 30% if stage unknown
    forecastedRevenue += (d.valueCents * prob) / 100
  })

  const forecast = {
    openDealsCount: deals.length,
    weightedRevenue: Math.round(forecastedRevenue) / 100,
    potentialRevenue: deals.reduce((sum, d) => sum + d.valueCents, 0) / 100,
  }

  return NextResponse.json({
    funnel,
    efficiency,
    forecast,
  })
}
