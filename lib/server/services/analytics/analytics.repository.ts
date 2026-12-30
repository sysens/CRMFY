import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"

import { toCallMetricBucket } from "./call-type"
import {
  buildCurrencyWhere,
  buildOpenDealWhere,
  buildWonDealWhere,
  currencyMatchValues,
} from "./deal-outcome"

export interface AnalyticsOrgScopeInput {
  orgUnitIds?: string[]
  departmentId?: string
  includeLegacyUnscoped?: boolean
}

// ---------------------------------------------------------------------------
// Raw SQL yordamchilari
//
// `createdAt`/`closedAt`/`stageChangedAt` ustunlari `timestamp(3)` (timezone'siz)
// bo'lib, UTC devor vaqtini saqlaydi. Shuning uchun JS lahzalarini ham aynan
// shu ko'rinishga o'tkazib solishtiramiz (DB sessiya timezone'iga bog'liq emas).
// Barcha qiymatlar Prisma.sql parametrlari orqali uzatiladi — string
// konkatenatsiya yo'q.
// ---------------------------------------------------------------------------

function utcTimestampSql(date: Date): Prisma.Sql {
  return Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`
}

/** UTC saqlangan `timestamp` ustunini IANA timezone'dagi devor vaqtiga o'tkazadi. */
function zonedColumnSql(column: Prisma.Sql, timeZone: string): Prisma.Sql {
  return Prisma.sql`((${column} AT TIME ZONE 'UTC') AT TIME ZONE ${timeZone}::text)`
}

function stageAgeSecondsSql(): Prisma.Sql {
  return Prisma.sql`EXTRACT(EPOCH FROM ((NOW() AT TIME ZONE 'UTC') - d."stageChangedAt"))`
}

function ownerConditionSql(ownerId: string | undefined): Prisma.Sql {
  return ownerId ? Prisma.sql`AND d."ownerId" = ${ownerId}` : Prisma.empty
}

/**
 * `buildConversationWhere` dagi org-scope shartlarining SQL ekvivalenti
 * (`c` — Conversation aliasi). Ikkalasi bir xil qoidani ifodalashi shart.
 * `memberSql` — bo'limi tekshiriladigan xodim; qo'ng'iroqlarda suhbat egasi emas, operator.
 */
export function buildConversationScopeSql(
  workspaceId: string,
  scope?: AnalyticsOrgScopeInput,
  memberSql: Prisma.Sql = Prisma.sql`c."assignedUserId"`
): Prisma.Sql {
  const orgUnitIds = scope?.orgUnitIds?.filter((orgUnitId) => orgUnitId.length > 0) ?? []
  const clauses: Prisma.Sql[] = []

  if (orgUnitIds.length > 0) {
    clauses.push(Prisma.sql`c."orgUnitId" IN (${Prisma.join(orgUnitIds)})`)

    if (scope?.includeLegacyUnscoped) {
      clauses.push(Prisma.sql`(
        c."orgUnitId" IS NULL
        AND EXISTS (
          SELECT 1 FROM "WorkspaceMember" wm
          WHERE wm."userId" = ${memberSql}
            AND wm."workspaceId" = ${workspaceId}
            AND wm."orgUnitId" IN (${Prisma.join(orgUnitIds)})
        )
      )`)
    }
  }

  if (scope?.departmentId) {
    clauses.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "WorkspaceMember" wm
      WHERE wm."userId" = ${memberSql}
        AND wm."workspaceId" = ${workspaceId}
        AND wm."departmentId" = ${scope.departmentId}
    )`)
  }

  if (clauses.length === 0) {
    return Prisma.empty
  }

  return Prisma.sql`AND (${Prisma.join(clauses, " OR ")})`
}

/** Lid, hujjat va ichki voronkalarda bitim bo'lmaydi: ular bitim tahliliga kirmaydi. */
const DEAL_PIPELINE_WHERE = {
  deletedAt: null,
  entityType: "deals",
  NOT: { name: { startsWith: "__crmfy_" } },
} satisfies Prisma.PipelineWhereInput

// ---------------------------------------------------------------------------
// /api/analytics (AnalyticsService)
// ---------------------------------------------------------------------------

export function findFunnelPipelines(workspaceId: string, ownerWhere: { ownerId?: string }) {
  return prisma.pipeline.findMany({
    where: { workspaceId, ...DEAL_PIPELINE_WHERE },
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

export function findEfficiencyUsers(workspaceId: string, userId?: string) {
  return prisma.user.findMany({
    where: {
      ...(userId ? { id: userId } : {}),
      memberships: { some: { workspaceId } },
    },
    select: {
      id: true,
      name: true,
      email: true,
    },
  })
}

export function groupDealCountsByOwner(where: Prisma.DealWhereInput) {
  return prisma.deal.groupBy({
    by: ["ownerId"],
    where,
    _count: { _all: true },
  })
}

export function groupDealValueByOwner(where: Prisma.DealWhereInput) {
  return prisma.deal.groupBy({
    by: ["ownerId"],
    where,
    _sum: { valueCents: true },
  })
}

export function findStageNames(workspaceId: string, stageIds: string[]) {
  return prisma.stage.findMany({
    where: { workspaceId, id: { in: stageIds } },
    select: { id: true, name: true },
  })
}

export function findWonDealsForVelocity(workspaceId: string, startDate: Date, ownerWhere: { ownerId?: string }) {
  return prisma.deal.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      closedAt: { gte: startDate },
      ...ownerWhere,
      AND: [buildWonDealWhere()],
    },
    select: {
      id: true,
      valueCents: true,
      currency: true,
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

/** O'chirilgan manbalar ham qaytadi: eski bitim va lidlar hali ularga bog'langan. */
export function findLeadSources(workspaceId: string) {
  return prisma.leadSource.findMany({
    where: { workspaceId },
    select: {
      id: true,
      name: true,
      slug: true,
      deletedAt: true,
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
          closedAt: { gte: start, lte: end },
          ...ownerWhere,
          AND: [buildWonDealWhere()],
        },
        select: { valueCents: true, currency: true, utmSource: true },
      },
    },
  })
}

export function findMarketingSpends(workspaceId: string, start: Date, end: Date, currency: string) {
  return prisma.marketingSpend.findMany({
    where: {
      workspaceId,
      periodStart: { gte: start },
      periodEnd: { lte: end },
      currency: { in: currencyMatchValues(currency) },
    },
  })
}

// ---------------------------------------------------------------------------
// Qo'ng'iroqlar analitikasi
// ---------------------------------------------------------------------------

export function buildMessageDateWhere(from?: Date, to?: Date): Prisma.MessageWhereInput {
  if (!from && !to) {
    return {}
  }

  return {
    createdAt: {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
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

/** Qo'ng'iroqlar umumiy ko'rsatkichlari: 5 ta alohida COUNT o'rniga 1 GROUP BY + 1 aggregate. */
export async function getCallMetrics(where: Prisma.MessageWhereInput) {
  const [typeGroups, duration] = await Promise.all([
    prisma.message.groupBy({
      by: ["callType"],
      where,
      _count: { _all: true },
    }),
    prisma.message.aggregate({
      where: {
        ...where,
        callDurationSeconds: { not: null, gt: 0 },
        // Eski yozuvlarda o'tkazib yuborilgan qo'ng'iroqning jiringlash vaqti davomiylik bo'lib saqlangan.
        NOT: { callType: "missed" },
      },
      _avg: { callDurationSeconds: true },
      _sum: { callDurationSeconds: true },
    }),
  ])

  const counts = { total: 0, incoming: 0, outgoing: 0, missed: 0 }
  for (const group of typeGroups) {
    const count = group._count._all
    counts.total += count
    const bucket = toCallMetricBucket(group.callType)
    if (bucket) counts[bucket] += count
  }

  return {
    ...counts,
    avgDurationSeconds: Math.round(duration._avg.callDurationSeconds ?? 0),
    totalDurationSeconds: duration._sum.callDurationSeconds ?? 0,
  }
}

export interface CallAssigneeBucketRow {
  userId: string
  callType: string
  count: number
  durationSum: number
  durationCount: number
}

/**
 * Xodimlar kesimidagi qo'ng'iroqlar — bitta GROUP BY so'rovi (avvalgi
 * har bir xodim uchun 5 ta COUNT, ya'ni N+1 o'rniga).
 * Utel qo'ng'irog'i uni qabul qilgan operatorga yoziladi: suhbat egasi har qo'ng'iroqda almashadi.
 */
export function groupCallMetricsByAssignee(input: {
  workspaceId: string
  from?: Date
  to?: Date
  userId?: string
  scope?: AnalyticsOrgScopeInput
}) {
  const operatorSql = Prisma.sql`COALESCE(uc."ownerUserId", c."assignedUserId")`
  return prisma.$queryRaw<CallAssigneeBucketRow[]>(Prisma.sql`
    SELECT
      ${operatorSql} AS "userId",
      m."callType" AS "callType",
      COUNT(*)::int AS "count",
      COALESCE(SUM(m."callDurationSeconds") FILTER (WHERE m."callDurationSeconds" > 0 AND m."callType" <> 'missed'), 0)::float8 AS "durationSum",
      (COUNT(*) FILTER (WHERE m."callDurationSeconds" > 0 AND m."callType" <> 'missed'))::int AS "durationCount"
    FROM "Message" m
    JOIN "Conversation" c
      ON c."workspaceId" = m."workspaceId"
      AND c."id" = m."conversationId"
    LEFT JOIN "Call" uc
      ON uc."workspaceId" = m."workspaceId"
      AND m."externalMessageId" LIKE 'utel:%'
      AND uc."utelCallId" = SUBSTRING(m."externalMessageId" FROM 6)
    WHERE m."workspaceId" = ${input.workspaceId}
      AND c."workspaceId" = ${input.workspaceId}
      AND m."callType" IS NOT NULL
      AND ${operatorSql} IS NOT NULL
      ${input.from ? Prisma.sql`AND m."createdAt" >= ${utcTimestampSql(input.from)}` : Prisma.empty}
      ${input.to ? Prisma.sql`AND m."createdAt" <= ${utcTimestampSql(input.to)}` : Prisma.empty}
      ${input.userId ? Prisma.sql`AND ${operatorSql} = ${input.userId}` : Prisma.empty}
      ${buildConversationScopeSql(input.workspaceId, input.scope, operatorSql)}
    GROUP BY 1, 2
  `)
}

export function findUsersByIds(userIds: string[]) {
  return prisma.user.findMany({
    where: { id: { in: userIds } },
    select: {
      id: true,
      name: true,
      email: true,
    },
  })
}

// ---------------------------------------------------------------------------
// Faollik xaritasi (SQL GROUP BY — xabarlar xotiraga yuklanmaydi)
// ---------------------------------------------------------------------------

export interface HeatmapBucketRow {
  /** PostgreSQL DOW: 0 = Yakshanba ... 6 = Shanba */
  dow: number
  hour: number
  count: number
}

export function groupHeatmapMessageBuckets(input: {
  workspaceId: string
  rangeStart: Date
  timeZone: string
  /** Berilsa — faqat shu foydalanuvchiga ko'rinadigan suhbatlar xabarlari. */
  scopeUserId?: string
}) {
  const localCreatedAt = zonedColumnSql(Prisma.sql`m."createdAt"`, input.timeZone)
  const scopeUserId = input.scopeUserId

  const joinSql = scopeUserId
    ? Prisma.sql`
      JOIN "Conversation" c
        ON c."workspaceId" = m."workspaceId"
        AND c."id" = m."conversationId"
      JOIN "ChannelAccount" ca
        ON ca."workspaceId" = c."workspaceId"
        AND ca."id" = c."channelAccountId"`
    : Prisma.empty

  const scopeSql = scopeUserId
    ? Prisma.sql`AND (
        c."assignedUserId" = ${scopeUserId}
        OR (
          c."assignedUserId" IS NULL
          AND (
            ca."userId" = ${scopeUserId}
            OR EXISTS (
              SELECT 1 FROM "ChannelAccountMember" cam
              WHERE cam."workspaceId" = c."workspaceId"
                AND cam."channelAccountId" = c."channelAccountId"
                AND cam."userId" = ${scopeUserId}
            )
          )
        )
      )`
    : Prisma.empty

  return prisma.$queryRaw<HeatmapBucketRow[]>(Prisma.sql`
    SELECT
      EXTRACT(DOW FROM ${localCreatedAt})::int AS "dow",
      EXTRACT(HOUR FROM ${localCreatedAt})::int AS "hour",
      COUNT(*)::int AS "count"
    FROM "Message" m
    ${joinSql}
    WHERE m."workspaceId" = ${input.workspaceId}
      AND m."createdAt" >= ${utcTimestampSql(input.rangeStart)}
      ${scopeSql}
    GROUP BY 1, 2
  `)
}

export function groupHeatmapTimelineBuckets(input: {
  workspaceId: string
  rangeStart: Date
  timeZone: string
}) {
  const localCreatedAt = zonedColumnSql(Prisma.sql`t."createdAt"`, input.timeZone)

  return prisma.$queryRaw<HeatmapBucketRow[]>(Prisma.sql`
    SELECT
      EXTRACT(DOW FROM ${localCreatedAt})::int AS "dow",
      EXTRACT(HOUR FROM ${localCreatedAt})::int AS "hour",
      COUNT(*)::int AS "count"
    FROM "TimelineEvent" t
    WHERE t."workspaceId" = ${input.workspaceId}
      AND t."createdAt" >= ${utcTimestampSql(input.rangeStart)}
    GROUP BY 1, 2
  `)
}

// ---------------------------------------------------------------------------
// Sotuv voronkasi
// ---------------------------------------------------------------------------

export function findFunnelPipelinesWithStages(input: {
  workspaceId: string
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
      ...DEAL_PIPELINE_WHERE,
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

/** Bosqichlar bo'yicha bitimlar soni — har bir bosqich uchun alohida COUNT o'rniga bitta GROUP BY. */
export function groupDealCountsByStage(where: Prisma.DealWhereInput) {
  return prisma.deal.groupBy({
    by: ["stageId"],
    where,
    _count: { _all: true },
  })
}

/** Bosqichlar bo'yicha summa (chaqiruvchi valyuta filtrini `where` ga qo'shadi). */
export function groupDealValueByStage(where: Prisma.DealWhereInput) {
  return prisma.deal.groupBy({
    by: ["stageId"],
    where,
    _count: { _all: true },
    _sum: { valueCents: true },
  })
}

// ---------------------------------------------------------------------------
// Savdo ko'rinishi (sales overview)
// ---------------------------------------------------------------------------

export function findWonDealsOverview(workspaceId: string, periodStart: Date, ownerId?: string) {
  return prisma.deal.findMany({
    where: {
      workspaceId,
      closedAt: { gte: periodStart },
      deletedAt: null,
      ...(ownerId ? { ownerId } : {}),
      AND: [buildWonDealWhere()],
    },
    select: {
      id: true,
      valueCents: true,
      currency: true,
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

export function aggregatePreviousWonDeals(
  workspaceId: string,
  prevStart: Date,
  periodStart: Date,
  ownerId: string | undefined,
  currency: string
) {
  return prisma.deal.aggregate({
    where: {
      workspaceId,
      closedAt: { gte: prevStart, lt: periodStart },
      deletedAt: null,
      ...(ownerId ? { ownerId } : {}),
      AND: [buildWonDealWhere(), buildCurrencyWhere(currency)],
    },
    _sum: { valueCents: true },
  })
}

export function countOpenDeals(workspaceId: string, ownerId?: string) {
  return prisma.deal.count({
    where: {
      workspaceId,
      deletedAt: null,
      ...(ownerId ? { ownerId } : {}),
      AND: [buildOpenDealWhere()],
    },
  })
}

export function countNewLeads(workspaceId: string, periodStart: Date, ownerId?: string) {
  return prisma.lead.count({ where: buildNewLeadsWhere(workspaceId, periodStart, ownerId) })
}

/** Davrda kelgan lidlardan yutilgan bitimga aylanganlari (konversiya 100% dan oshmaydi). */
export function countWonNewLeads(workspaceId: string, periodStart: Date, ownerId?: string) {
  return prisma.lead.count({
    where: {
      ...buildNewLeadsWhere(workspaceId, periodStart, ownerId),
      deals: {
        some: {
          deletedAt: null,
          closedAt: { gte: periodStart },
          ...(ownerId ? { ownerId } : {}),
          AND: [buildWonDealWhere()],
        },
      },
    },
  })
}

function buildNewLeadsWhere(workspaceId: string, periodStart: Date, ownerId?: string): Prisma.LeadWhereInput {
  return {
    workspaceId,
    createdAt: { gte: periodStart },
    deletedAt: null,
    ...(ownerId ? { ownerId } : {}),
  }
}

// ---------------------------------------------------------------------------
// Savdo tezligi (velocity) — SQL agregatlar, bitimlar xotiraga yuklanmaydi
// ---------------------------------------------------------------------------

/**
 * Hamma bosqichlar (o'chirilganlari ham: yutilgan bitimlarni aniqlash uchun kerak).
 * `pipelineName` faqat amaldagi bitim voronkasida bor, qolganlarida null.
 */
export async function findVelocityStages(workspaceId: string) {
  const [stages, dealPipelines] = await Promise.all([
    prisma.stage.findMany({
      where: { workspaceId },
      select: { id: true, name: true, stageType: true, deletedAt: true, pipelineId: true },
      orderBy: [{ pipelineId: "asc" }, { order: "asc" }],
    }),
    prisma.pipeline.findMany({
      where: { workspaceId, ...DEAL_PIPELINE_WHERE },
      select: { id: true, name: true },
    }),
  ])
  const pipelineNames = new Map(dealPipelines.map((pipeline) => [pipeline.id, pipeline.name]))

  return stages.map((stage) => ({ ...stage, pipelineName: pipelineNames.get(stage.pipelineId) ?? null }))
}

export interface VelocityWonCycleRow {
  count: number
  avgSeconds: number
}

/**
 * Yutilgan bitimlarning o'rtacha yopilish vaqti.
 * Yutilgan = status "won" YOKI bosqichi yutilgan turdagi (`wonStageIds`
 * chaqiruvchida `getEffectiveStageType` bilan hisoblanadi — buildWonDealWhere bilan bir xil qoida).
 */
export function aggregateWonDealCycle(input: {
  workspaceId: string
  wonStageIds: string[]
  ownerId?: string
  closedFrom: Date
  closedTo?: Date
}) {
  const wonCondition = input.wonStageIds.length > 0
    ? Prisma.sql`(d."status" = 'won' OR d."stageId" IN (${Prisma.join(input.wonStageIds)}))`
    : Prisma.sql`d."status" = 'won'`

  return prisma.$queryRaw<VelocityWonCycleRow[]>(Prisma.sql`
    SELECT
      COUNT(*)::int AS "count",
      COALESCE(AVG(EXTRACT(EPOCH FROM (d."closedAt" - d."createdAt"))), 0)::float8 AS "avgSeconds"
    FROM "Deal" d
    WHERE d."workspaceId" = ${input.workspaceId}
      AND d."deletedAt" IS NULL
      AND d."closedAt" IS NOT NULL
      AND d."closedAt" >= ${utcTimestampSql(input.closedFrom)}
      ${input.closedTo ? Prisma.sql`AND d."closedAt" <= ${utcTimestampSql(input.closedTo)}` : Prisma.empty}
      AND ${wonCondition}
      ${ownerConditionSql(input.ownerId)}
  `)
}

export interface VelocityStageSummaryRow {
  stageId: string
  dealCount: number
  avgSeconds: number
}

export interface VelocityStageDealRow {
  id: string
  title: string | null
  stageId: string
  ageSeconds: number
}

/**
 * Ochiq bitimlar sharti: status won/lost emas va bosqich yopiq (won/lost
 * turidagi) emas — `openStageIds` faqat ochiq bosqichlarni o'z ichiga oladi.
 * Chaqiruvchi `openStageIds` bo'sh emasligini kafolatlashi kerak.
 */
function openDealsInStagesSql(input: { workspaceId: string; openStageIds: string[]; ownerId?: string }): Prisma.Sql {
  return Prisma.sql`
    d."workspaceId" = ${input.workspaceId}
    AND d."deletedAt" IS NULL
    AND d."status" NOT IN ('won', 'lost')
    AND d."stageId" IN (${Prisma.join(input.openStageIds)})
    ${ownerConditionSql(input.ownerId)}
  `
}

export function aggregateOpenDealsByStage(input: { workspaceId: string; openStageIds: string[]; ownerId?: string }) {
  return prisma.$queryRaw<VelocityStageSummaryRow[]>(Prisma.sql`
    SELECT
      d."stageId" AS "stageId",
      COUNT(*)::int AS "dealCount",
      COALESCE(AVG(${stageAgeSecondsSql()}), 0)::float8 AS "avgSeconds"
    FROM "Deal" d
    WHERE ${openDealsInStagesSql(input)}
    GROUP BY d."stageId"
  `)
}

/** Har bir bosqichda eng uzoq turgan `perStage` ta ochiq bitim (window function bilan). */
export function findOldestOpenDealsByStage(input: {
  workspaceId: string
  openStageIds: string[]
  ownerId?: string
  perStage: number
}) {
  return prisma.$queryRaw<VelocityStageDealRow[]>(Prisma.sql`
    SELECT ranked."id", ranked."title", ranked."stageId", ranked."ageSeconds"
    FROM (
      SELECT
        d."id",
        d."title",
        d."stageId",
        (${stageAgeSecondsSql()})::float8 AS "ageSeconds",
        ROW_NUMBER() OVER (PARTITION BY d."stageId" ORDER BY d."stageChangedAt" ASC, d."id" ASC) AS "rowNumber"
      FROM "Deal" d
      WHERE ${openDealsInStagesSql(input)}
    ) ranked
    WHERE ranked."rowNumber" <= ${input.perStage}::int
  `)
}

// ---------------------------------------------------------------------------
// ROI
// ---------------------------------------------------------------------------

export function findWonDealsWithAttribution(
  workspaceId: string,
  input: { ownerId?: string; closedFrom: Date; closedTo?: Date }
) {
  return prisma.deal.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      closedAt: {
        gte: input.closedFrom,
        ...(input.closedTo ? { lte: input.closedTo } : {}),
      },
      ...(input.ownerId ? { ownerId: input.ownerId } : {}),
      AND: [buildWonDealWhere()],
    },
    select: {
      id: true,
      valueCents: true,
      currency: true,
      ownerId: true,
      contactId: true,
      leadId: true,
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

/** Davr bilan kesishgan xarajat yozuvlari (yozuv davri tahlil oralig'i bilan ustma-ust tushsa). */
function buildMarketingSpendPeriodWhere(
  workspaceId: string,
  from: Date,
  to?: Date
): Prisma.MarketingSpendWhereInput {
  return {
    workspaceId,
    periodEnd: { gte: from },
    ...(to ? { periodStart: { lte: to } } : {}),
  }
}

export function groupMarketingSpendByUtmSource(
  workspaceId: string,
  input: { currency: string; from: Date; to?: Date }
) {
  return prisma.marketingSpend.groupBy({
    by: ["utmSource"],
    where: {
      ...buildMarketingSpendPeriodWhere(workspaceId, input.from, input.to),
      currency: { in: currencyMatchValues(input.currency) },
    },
    _sum: { amountCents: true },
  })
}

export function countMarketingSpendOutsideCurrency(
  workspaceId: string,
  input: { currency: string; from: Date; to?: Date }
) {
  return prisma.marketingSpend.count({
    where: {
      ...buildMarketingSpendPeriodWhere(workspaceId, input.from, input.to),
      currency: { notIn: currencyMatchValues(input.currency) },
    },
  })
}

export function findLeadsWithAttribution(
  workspaceId: string,
  input: { ownerId?: string; createdFrom: Date; createdTo?: Date }
) {
  return prisma.lead.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      createdAt: {
        gte: input.createdFrom,
        ...(input.createdTo ? { lte: input.createdTo } : {}),
      },
      ...(input.ownerId ? { ownerId: input.ownerId } : {}),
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
