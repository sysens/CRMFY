import { prisma } from "@/lib/server/db"
import { Prisma } from "@prisma/client"
import { PipelineStats, StageStats, DashboardFilters, getPeriodBoundaries, buildBaseWhere } from "./types"

export async function fetchPipelineStats(filters: DashboardFilters): Promise<{
  pipelines: PipelineStats[]
  allPipelines: { id: string; name: string }[]
}> {
  const { start, end } = getPeriodBoundaries(
    filters.period,
    filters.tzOffsetMinutes,
    filters.customStartDate,
    filters.customEndDate
  )
  const createdAtFilter = filters.period !== "all" ? { createdAt: { gte: start, lte: end } } : {}
  const baseWhere = buildBaseWhere(
    filters.workspaceId,
    filters.branchIdFilter,
    filters.canViewAllDeals,
    filters.userId,
    filters.pipelineIdFilter
  )

  const pipelinesWhere: { workspaceId: string; id?: string } = { workspaceId: filters.workspaceId }
  if (filters.pipelineIdFilter) pipelinesWhere.id = filters.pipelineIdFilter

  const [pipelines, allPipelinesList, dealsGrouped] = await Promise.all([
    prisma.pipeline.findMany({
      where: pipelinesWhere,
      include: { stages: { orderBy: { order: "asc" } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.pipeline.findMany({
      where: { workspaceId: filters.workspaceId },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.deal.groupBy({
      by: ["pipelineId", "stageId"],
      where: { ...baseWhere, ...createdAtFilter },
      _count: { id: true },
      _sum: { valueCents: true },
    }),
  ])

  const pipelineIds = pipelines.map((p) => p.id)
  const dealsByStage = new Map<string, { count: number; totalValueCents: number }>()
  for (const row of dealsGrouped) {
    if (pipelineIds.includes(row.pipelineId)) {
      dealsByStage.set(row.stageId, {
        count: row._count.id,
        totalValueCents: row._sum.valueCents ?? 0,
      })
    }
  }

  const allPipelines = allPipelinesList.map((p) => ({ id: p.id, name: p.name }))
  const pipelineStats: PipelineStats[] = pipelines.map((pipeline) => {
    const stages: StageStats[] = pipeline.stages.map((stage) => {
      const s = dealsByStage.get(stage.id) || { count: 0, totalValueCents: 0 }
      return {
        stageId: stage.id,
        stageName: stage.name,
        stageColor: stage.color,
        stageOrder: stage.order,
        count: s.count,
        totalValueCents: s.totalValueCents,
      }
    })

    return {
      pipelineId: pipeline.id,
      pipelineName: pipeline.name,
      totalValueCents: stages.reduce((sum, s) => sum + s.totalValueCents, 0),
      dealCount: stages.reduce((sum, s) => sum + s.count, 0),
      stages,
    }
  })

  return { pipelines: pipelineStats, allPipelines }
}
