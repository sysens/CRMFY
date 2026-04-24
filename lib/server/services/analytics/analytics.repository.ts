import type { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"

interface AnalyticsOrgScopeInput {
  orgUnitIds?: string[]
  departmentId?: string
  includeLegacyUnscoped?: boolean
}

export function findFunnelPipelines(workspaceId: string, ownerWhere: { ownerId?: string }) {
  return prisma.pipeline.findMany({
    where: { workspaceId, deletedAt: null },
    include: {
      stages: {
        where: { deletedAt: null },
        orderBy: { order: "asc" },
        include: {
          _count: {
            select: { deals: { where: { deletedAt: null, ...ownerWhere } } },
          },
        },
      },
    },
  })
}

export function findEfficiencyUser(workspaceId: string, userId: string) {
  return prisma.user.findFirst({
    where: {
      id: userId,
      memberships: { some: { workspaceId } },
    },
    include: {
      ownedDeals: {
        where: { workspaceId, deletedAt: null },
      },
    },
  })
}

export function findEfficiencyManagers(workspaceId: string) {
  return prisma.user.findMany({
    where: {
      memberships: { some: { workspaceId } },
    },
    include: {
      ownedDeals: {
        where: { workspaceId, deletedAt: null },
      },
    },
  })
}

export function findForecastDeals(workspaceId: string, ownerWhere: { ownerId?: string }) {
  return prisma.deal.findMany({
    where: { workspaceId, deletedAt: null, status: "open", ...ownerWhere },
    include: { stage: true },
  })
}

export function findWonDealsForVelocity(workspaceId: string, startDate: Date, ownerWhere: { ownerId?: string }) {
  return prisma.deal.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      status: "won",
      closedAt: { gte: startDate },
      ...ownerWhere,
    },
    select: {
      id: true,
      valueCents: true,
      createdAt: true,
      closedAt: true,
    },
  })
}

export function countClosedDealsForVelocity(workspaceId: string, startDate: Date, ownerWhere: { ownerId?: string }) {
  return prisma.deal.count({
    where: {
      workspaceId,
      deletedAt: null,
      closedAt: { gte: startDate },
      ...ownerWhere,
    },
  })
}

export function findLeadSources(workspaceId: string) {
  return prisma.leadSource.findMany({
    where: { workspaceId, deletedAt: null },
    select: {
      id: true,
      name: true,
      slug: true,
    },
  })
}

export function findLeadSourcesWithWonDeals(workspaceId: string, start: Date, end: Date, ownerWhere: { ownerId?: string }) {
  return prisma.leadSource.findMany({
    where: { workspaceId, deletedAt: null },
    include: {
      deals: {
        where: {
          deletedAt: null,
          status: "won",
          closedAt: { gte: start, lte: end },
          ...ownerWhere,
        },
        select: { valueCents: true, utmSource: true },
      },
    },
  })
}

export function findMarketingSpends(workspaceId: string, start: Date, end: Date) {
  return prisma.marketingSpend.findMany({
    where: {
      workspaceId,
      periodStart: { gte: start },
      periodEnd: { lte: end },
    },
  })
}

export function buildMessageDateWhere(from?: string, to?: string): Prisma.MessageWhereInput {
  if (!from && !to) {
    return {}
  }

  return {
    createdAt: {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(to) } : {}),
    },
  }
}

export function buildConversationWhere(
  workspaceId: string,
  userId?: string,
  scope?: AnalyticsOrgScopeInput
): Prisma.ConversationWhereInput {
  const orgUnitIds = scope?.orgUnitIds?.filter((orgUnitId) => orgUnitId.length > 0) ?? []
  const scopeClauses: Prisma.ConversationWhereInput[] = []

  if (orgUnitIds.length > 0) {
    scopeClauses.push({
      orgUnitId: { in: orgUnitIds },
    })

    if (scope?.includeLegacyUnscoped) {
      scopeClauses.push({
        orgUnitId: null,
        assignedUser: {
          memberships: {
            some: {
              workspaceId,
              orgUnitId: { in: orgUnitIds },
            },
          },
        },
      })
    }
  }

  if (scope?.departmentId) {
    scopeClauses.push({
      assignedUser: {
        memberships: {
          some: {
            workspaceId,
            departmentId: scope.departmentId,
          },
        },
      },
    })
  }

  return {
    workspaceId,
    ...(userId ? { assignedUserId: userId } : {}),
    ...(scopeClauses.length > 0 ? { OR: scopeClauses } : {}),
  }
}

export async function getCallMetrics(where: Prisma.MessageWhereInput) {
  const [total, incoming, outgoing, missed, duration] = await Promise.all([
    prisma.message.count({ where }),
    prisma.message.count({ where: { ...where, callType: "incoming" } }),
    prisma.message.count({ where: { ...where, callType: "outgoing" } }),
    prisma.message.count({ where: { ...where, callType: "missed" } }),
    prisma.message.aggregate({
      where: {
        ...where,
        callDurationSeconds: { not: null, gt: 0 },
      },
      _avg: { callDurationSeconds: true },
      _sum: { callDurationSeconds: true },
    }),
  ])

  return {
    total,
    incoming,
    outgoing,
    missed,
    avgDurationSeconds: Math.round(duration._avg.callDurationSeconds ?? 0),
    totalDurationSeconds: duration._sum.callDurationSeconds ?? 0,
  }
}

export function findHeatmapMessages(input: {
  workspaceId: string
  canViewAllDeals: boolean
  userId: string
  rangeStart: Date
}) {
  return prisma.message.findMany({
    where: {
      workspaceId: input.workspaceId,
      createdAt: { gte: input.rangeStart },
      ...(input.canViewAllDeals
        ? {}
        : {
            conversation: {
              OR: [
                { assignedUserId: input.userId },
                {
                  AND: [
                    { assignedUserId: null },
                    {
                      channelAccount: {
                        OR: [
                          { userId: input.userId },
                          {
                            members: {
                              some: {
                                workspaceId: input.workspaceId,
                                userId: input.userId,
                              },
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              ],
            },
          }),
    },
    select: {
      createdAt: true,
    },
  })
}

export function findHeatmapTimelineEvents(workspaceId: string, rangeStart: Date) {
  return prisma.timelineEvent.findMany({
    where: {
      workspaceId,
      createdAt: { gte: rangeStart },
    },
    select: { createdAt: true },
  })
}

export function findAssignedConversationUsers(where: Prisma.ConversationWhereInput) {
  return prisma.conversation.findMany({
    where: {
      ...where,
      assignedUserId: { not: null },
    },
    select: {
      assignedUserId: true,
      assignedUser: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
    distinct: ["assignedUserId"],
  })
}

export function findFunnelPipelinesWithStages(input: {
  workspaceId: string
  pipelineId?: string
  orgUnitIds?: string[]
  departmentId?: string
  includeLegacyUnscoped?: boolean
}) {
  const orgUnitIds = input.orgUnitIds?.filter((orgUnitId) => orgUnitId.length > 0) ?? []
  const pipelineScopeClauses: Prisma.PipelineWhereInput[] = []

  if (orgUnitIds.length > 0) {
    pipelineScopeClauses.push({
      orgUnitId: { in: orgUnitIds },
    })
  }

  if (input.departmentId) {
    pipelineScopeClauses.push({
      departmentId: input.departmentId,
    })
  }

  if (input.includeLegacyUnscoped && (orgUnitIds.length > 0 || input.departmentId)) {
    pipelineScopeClauses.push({
      orgUnitId: null,
    })
  }

  return prisma.pipeline.findMany({
    where: {
      workspaceId: input.workspaceId,
      deletedAt: null,
      ...(input.pipelineId ? { id: input.pipelineId } : {}),
      ...(pipelineScopeClauses.length > 0 ? { OR: pipelineScopeClauses } : {}),
    },
    include: {
      stages: {
        where: { deletedAt: null },
        orderBy: { order: "asc" },
      },
    },
    orderBy: { createdAt: "asc" },
  })
}

export function countDealsByStage(where: Prisma.DealWhereInput) {
  return prisma.deal.count({ where })
}

export function aggregateDealValue(where: Prisma.DealWhereInput) {
  return prisma.deal.aggregate({
    where,
    _sum: { valueCents: true },
  })
}

export function findWonDealsOverview(workspaceId: string, periodStart: Date, ownerWhere: { ownerId?: string }) {
  return prisma.deal.findMany({
    where: {
      workspaceId,
      status: "won",
      closedAt: { gte: periodStart },
      deletedAt: null,
      ...ownerWhere,
    },
    select: {
      id: true,
      valueCents: true,
      closedAt: true,
      ownerId: true,
      owner: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      pipeline: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  })
}

export function aggregatePreviousWonDeals(workspaceId: string, prevStart: Date, periodStart: Date, ownerWhere: { ownerId?: string }) {
  return prisma.deal.aggregate({
    where: {
      workspaceId,
      status: "won",
      closedAt: { gte: prevStart, lt: periodStart },
      deletedAt: null,
      ...ownerWhere,
    },
    _sum: { valueCents: true },
    _count: true,
  })
}

export function countOpenDeals(workspaceId: string, ownerWhere: { ownerId?: string }) {
  return prisma.deal.count({
    where: {
      workspaceId,
      status: "open",
      deletedAt: null,
      ...ownerWhere,
    },
  })
}

export function countNewLeads(workspaceId: string, periodStart: Date) {
  return prisma.lead.count({
    where: {
      workspaceId,
      createdAt: { gte: periodStart },
      deletedAt: null,
    },
  })
}

export function findVelocityWonDeals(workspaceId: string, ownerScope?: string) {
  return prisma.deal.findMany({
    where: {
      workspaceId,
      status: "won",
      deletedAt: null,
      ...(ownerScope ? { ownerId: ownerScope } : {}),
    },
    select: {
      id: true,
      createdAt: true,
      closedAt: true,
    },
  })
}

export function findVelocityOpenDeals(workspaceId: string, ownerScope?: string) {
  return prisma.deal.findMany({
    where: {
      workspaceId,
      status: "open",
      deletedAt: null,
      ...(ownerScope ? { ownerId: ownerScope } : {}),
    },
    select: {
      id: true,
      title: true,
      stageId: true,
      stageChangedAt: true,
    },
  })
}

export function findVelocityStages(workspaceId: string) {
  return prisma.stage.findMany({
    where: { workspaceId, deletedAt: null },
    select: { id: true, name: true },
  })
}

export function findWonDealsWithAttribution(workspaceId: string, ownerScope?: string) {
  return prisma.deal.findMany({
    where: {
      workspaceId,
      status: "won",
      deletedAt: null,
      ...(ownerScope ? { ownerId: ownerScope } : {}),
    },
    select: {
      id: true,
      valueCents: true,
      leadSourceId: true,
      utmSource: true,
      contact: {
        select: {
          leadSourceId: true,
          identities: {
            orderBy: {
              createdAt: "asc",
            },
            take: 1,
            select: {
              provider: true,
            },
          },
        },
      },
    },
  })
}

export function groupMarketingSpendByUtmSource(workspaceId: string) {
  return prisma.marketingSpend.groupBy({
    by: ["utmSource"],
    where: { workspaceId },
    _sum: { amountCents: true },
  })
}

export function findLeadsWithAttribution(workspaceId: string, ownerScope?: string) {
  return prisma.lead.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      ...(ownerScope ? { ownerId: ownerScope } : {}),
    },
    select: {
      id: true,
      leadSourceId: true,
      utmSource: true,
      contact: {
        select: {
          leadSourceId: true,
          identities: {
            orderBy: {
              createdAt: "asc",
            },
            take: 1,
            select: {
              provider: true,
            },
          },
        },
      },
    },
  })
}
