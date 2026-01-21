import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermission } from "@/lib/server/permissions"
import { forbidden } from "@/lib/server/response"
import { Prisma } from "@prisma/client"
import { cachedQuery, CACHE_STRATEGIES, getCacheKey } from "@/lib/server/db/cache"

export const dynamic = "force-dynamic"

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const canViewDeals = hasPermission(auth.member.role, "deals:view_all")
  if (!canViewDeals) {
    return forbidden()
  }

  const { searchParams } = new URL(req.url)
  const pipelineId = searchParams.get("pipelineId")
  const search = searchParams.get("search")?.trim()
  const ownerId = searchParams.get("ownerId")
  const branchId = searchParams.get("branchId")
  const cursor = searchParams.get("cursor")
  const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100)
  const stageId = searchParams.get("stageId")

  const shouldCache = !search && !cursor && !ownerId && !branchId && !stageId
  const cacheKey = getCacheKey("deals", auth.workspace.id, `kanban:${pipelineId || 'all'}:${limit}`)

  const where: Prisma.DealWhereInput = {
    workspaceId: auth.workspace.id,
    deletedAt: null,
  }

  if (pipelineId) {
    where.stage = { pipelineId }
  }

  if (ownerId) {
    where.ownerId = ownerId
  }

  if (branchId) {
    where.branchId = branchId
  }

  if (stageId) {
    where.stageId = stageId
  }

  if (search) {
    where.OR = [
      { title: { contains: search, mode: "insensitive" } },
      { contact: { name: { contains: search, mode: "insensitive" } } },
      { contact: { email: { contains: search, mode: "insensitive" } } },
    ]
  }

  if (cursor) {
    where.id = { lt: cursor }
  }

  const stageWhere: Prisma.StageWhereInput = {
    pipeline: {
      workspaceId: auth.workspace.id,
      deletedAt: null,
      ...(pipelineId ? { id: pipelineId } : {}),
    },
  }

  const stagesCacheKey = getCacheKey("stages", auth.workspace.id, pipelineId || 'all')
  const statsCacheKey = getCacheKey("deal-stats", auth.workspace.id, pipelineId || 'all')

  const fetchStages = async () => {
    return prisma.stage.findMany({
      where: stageWhere,
      select: {
        id: true,
        name: true,
        color: true,
        order: true,
        pipelineId: true,
        stageType: true,
      },
      orderBy: { order: "asc" },
    })
  }

  const fetchAggregations = async () => {
    return prisma.deal.groupBy({
      by: ['stageId'],
      where: {
        workspaceId: auth.workspace.id,
        deletedAt: null,
        ...(pipelineId ? { stage: { pipelineId } } : {}),
      },
      _count: { id: true },
      _sum: { valueCents: true },
    })
  }

  const fetchKanbanData = async () => {
    const dealsCacheKey = getCacheKey("deals-list", auth.workspace.id, pipelineId || 'all', limit.toString(), cursor || 'none', search || 'none', ownerId || 'all', branchId || 'all', stageId || 'all')
    
    const fetchDeals = () => prisma.deal.findMany({
      where,
      select: {
        id: true,
        title: true,
        valueCents: true,
        currency: true,
        stageId: true,
        closedAt: true,
        createdAt: true,
        stageChangedAt: true,
        tags: true,
        contact: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
        owner: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        stage: {
          select: {
            id: true,
            name: true,
            color: true,
            pipelineId: true,
          },
        },
        _count: {
          select: {
            tasks: { where: { isDone: false } },
          },
        },
      },
      orderBy: [
        { stageChangedAt: "desc" },
        { id: "desc" },
      ],
      take: limit + 1,
    })

    const [deals, stages, stageAggregations] = await Promise.all([
      cachedQuery(dealsCacheKey, fetchDeals, { 
        ttl: 300,
        tags: [`deals:${auth.workspace.id}`] 
      }),
      cachedQuery(stagesCacheKey, fetchStages, { 
        ttl: 3600,
        tags: [`stages:${auth.workspace.id}`] 
      }),
      cachedQuery(statsCacheKey, fetchAggregations, { 
        ttl: 300,
        tags: [`deals:${auth.workspace.id}`] 
      }),
    ])
    return { deals, stages, stageAggregations }
  }

  const { deals, stages, stageAggregations } = shouldCache
    ? await cachedQuery(cacheKey, fetchKanbanData, {
        ttl: CACHE_STRATEGIES.deals.ttl,
        tags: [`deals:${auth.workspace.id}`]
      })
    : await fetchKanbanData()

  const stageStats = new Map<string, { count: number; totalValue: number }>()
  for (const agg of stageAggregations) {
    stageStats.set(agg.stageId, {
      count: agg._count.id,
      totalValue: Number(agg._sum.valueCents) || 0,
    })
  }

  const hasMore = deals.length > limit
  const dealsToReturn = hasMore ? deals.slice(0, limit) : deals
  const nextCursor = hasMore ? dealsToReturn[dealsToReturn.length - 1]?.id : null

  const dealsByStage = new Map<string, typeof dealsToReturn>()
  
  for (const stage of stages) {
    dealsByStage.set(stage.id, [])
  }
  
  for (const deal of dealsToReturn) {
    const stageDeals = dealsByStage.get(deal.stageId)
    if (stageDeals) {
      stageDeals.push(deal)
    }
  }

  const columns = stages.map(stage => {
    const stats = stageStats.get(stage.id) || { count: 0, totalValue: 0 }
    return {
      ...stage,
      deals: dealsByStage.get(stage.id) || [],
      totalDeals: stats.count,
      totalValue: stats.totalValue,
    }
  })

  return NextResponse.json({
    columns,
    nextCursor,
    hasMore,
  })
})
