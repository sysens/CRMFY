import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })

  if (!auth.workspace) return NextResponse.json({ error: "Workspace topilmadi" }, { status: 400 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "analytics", "view"))) {
    return NextResponse.json({ error: "Missing permission: analytics:view" }, { status: 403 })
  }
  const workspaceId = auth.workspace.id
  const canViewAllDeals = await hasPermissionForAuth(auth, "deals:view_all")
  const ownerScope = canViewAllDeals ? undefined : auth.user.id

  // 1. Get revenue from won deals grouped by UTM source
  const revenueData = await prisma.deal.groupBy({
    by: ["utmSource"],
    where: {
      workspaceId,
      status: "won",
      deletedAt: null,
      ...(ownerScope ? { ownerId: ownerScope } : {}),
    },
    _sum: {
      valueCents: true,
    },
    _count: {
      id: true,
    },
  })

  // 2. Get marketing spend grouped by UTM source
  const spendData = canViewAllDeals
    ? await prisma.marketingSpend.groupBy({
        by: ["utmSource"],
        where: {
          workspaceId,
        },
        _sum: {
          amountCents: true,
        },
      })
    : []

  // 3. Merge data
  const sources = new Set([
...revenueData.map((d) => d.utmSource || "To'g'ridan-to'g'ri / Noma'lum"),
      ...spendData.map((s) => s.utmSource || "To'g'ridan-to'g'ri / Noma'lum"),
  ])

  const formattedData = Array.from(sources).map((source) => {
    const revItem = revenueData.find((d) => (d.utmSource || "To'g'ridan-to'g'ri / Noma'lum") === source)
    const spendItem = spendData.find((s) => (s.utmSource || "To'g'ridan-to'g'ri / Noma'lum") === source)

    const revenue = (revItem?._sum.valueCents || 0) / 100
    const spend = (spendItem?._sum.amountCents || 0) / 100
    const profit = revenue - spend
    const roi = spend > 0 ? (profit / spend) * 100 : 0

    return {
      source,
      revenue,
      spend,
      profit,
      roi: Math.round(roi * 100) / 100,
      dealCount: revItem?._count.id || 0,
    }
  })

  return NextResponse.json({ roiData: formattedData })
}
