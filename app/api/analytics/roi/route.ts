import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { canViewAnalyticsForAuth, hasPermissionForAuth } from "@/lib/server/permissions"

const DIRECT_SOURCE_KEY = "direct"
const DIRECT_SOURCE_LABEL = "To'g'ridan-to'g'ri"

interface SourceMeta {
  id: string
  name: string
  slug: string
}

interface SourceResolution {
  key: string
  label: string
}

interface RoiAggregateRow {
  source: string
  revenue: number
  spend: number
  profit: number
  roi: number
  dealCount: number
}

interface LeadSourceAggregateRow {
  source: string
  leadCount: number
  dealCount: number
  percentage: number
}

interface MarketingSpendGroupRow {
  utmSource: string | null
  _sum: {
    amountCents: number | null
  }
}

type RoiProvider =
  | "telegram"
  | "whatsapp"
  | "instagram"
  | "facebook"
  | "tiktok"
  | "httpsms"
  | "amocrm"
  | "sleekflow"
  | "email"
  | "webhook"

interface LeadLikeRecord {
  leadSourceId: string | null
  utmSource: string | null
  contactLeadSourceId: string | null
  provider: RoiProvider | null
}

const PROVIDER_LABELS: Record<RoiProvider, string> = {
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  httpsms: "SMS",
  amocrm: "AmoCRM",
  sleekflow: "SleekFlow",
  email: "Email",
  webhook: "Webhook",
}

function normalizeSourceValue(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase()
}

function resolveWithUtmOnly(
  utmSource: string | null,
  sourceBySlug: Map<string, SourceMeta>,
  sourceByName: Map<string, SourceMeta>,
): SourceResolution {
  const normalized = normalizeSourceValue(utmSource)
  if (!normalized) {
    return { key: DIRECT_SOURCE_KEY, label: DIRECT_SOURCE_LABEL }
  }

  const matched = sourceBySlug.get(normalized) || sourceByName.get(normalized)
  if (matched) {
    return { key: matched.slug, label: matched.name }
  }

  return { key: `utm:${normalized}`, label: utmSource?.trim() || DIRECT_SOURCE_LABEL }
}

function resolveSource(
  payload: LeadLikeRecord,
  sourceById: Map<string, SourceMeta>,
  sourceBySlug: Map<string, SourceMeta>,
  sourceByName: Map<string, SourceMeta>,
): SourceResolution {
  const lookupById = (sourceId: string | null): SourceResolution | null => {
    if (!sourceId) return null
    const matched = sourceById.get(sourceId)
    if (!matched) return null
    return { key: matched.slug, label: matched.name }
  }

  const fromLead = lookupById(payload.leadSourceId)
  if (fromLead) return fromLead

  const fromContact = lookupById(payload.contactLeadSourceId)
  if (fromContact) return fromContact

  const normalizedUtm = normalizeSourceValue(payload.utmSource)
  if (normalizedUtm) {
    const matchedUtm = sourceBySlug.get(normalizedUtm) || sourceByName.get(normalizedUtm)
    if (matchedUtm) {
      return { key: matchedUtm.slug, label: matchedUtm.name }
    }
    return { key: `utm:${normalizedUtm}`, label: payload.utmSource?.trim() || DIRECT_SOURCE_LABEL }
  }

  if (payload.provider) {
    const normalizedProvider = normalizeSourceValue(payload.provider)
    const mapped = sourceBySlug.get(normalizedProvider) || sourceByName.get(normalizedProvider)
    if (mapped) {
      return { key: mapped.slug, label: mapped.name }
    }

    return {
      key: `provider:${normalizedProvider}`,
      label: PROVIDER_LABELS[payload.provider] ?? payload.provider,
    }
  }

  return { key: DIRECT_SOURCE_KEY, label: DIRECT_SOURCE_LABEL }
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 })
  if (!auth.workspace) return NextResponse.json({ error: "Workspace topilmadi" }, { status: 400 })
  if (!auth.membership) return NextResponse.json({ error: "Ruxsat berilmagan" }, { status: 403 })
  if (!(await canViewAnalyticsForAuth(auth))) {
    return NextResponse.json({ error: "Sizda analitikani ko'rish huquqi yo'q" }, { status: 403 })
  }

  const workspaceId = auth.workspace.id
  const canViewAllDeals = await hasPermissionForAuth(auth, "deals:view_all")
  const canViewAllLeads = await hasPermissionForAuth(auth, "leads:view_all")
  const ownerDealScope = canViewAllDeals ? undefined : auth.user.id
  const ownerLeadScope = canViewAllLeads ? undefined : auth.user.id

  const [leadSources, wonDeals, spendGroups, leads] = await Promise.all([
    prisma.leadSource.findMany({
      where: {
        workspaceId,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        slug: true,
      },
    }),
    prisma.deal.findMany({
      where: {
        workspaceId,
        status: "won",
        deletedAt: null,
        ...(ownerDealScope ? { ownerId: ownerDealScope } : {}),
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
    }),
    prisma.marketingSpend.groupBy({
      by: ["utmSource"],
      where: { workspaceId },
      _sum: { amountCents: true },
    }),
    prisma.lead.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        ...(ownerLeadScope ? { ownerId: ownerLeadScope } : {}),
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
    }),
  ])

  const sourceById = new Map<string, SourceMeta>()
  const sourceBySlug = new Map<string, SourceMeta>()
  const sourceByName = new Map<string, SourceMeta>()

  for (const source of leadSources) {
    sourceById.set(source.id, source)
    sourceBySlug.set(normalizeSourceValue(source.slug), source)
    sourceByName.set(normalizeSourceValue(source.name), source)
  }

  const roiMap = new Map<string, RoiAggregateRow>()
  const visibleSourceKeys = new Set<string>()
  const ensureRoiRow = (key: string, label: string): RoiAggregateRow => {
    const existing = roiMap.get(key)
    if (existing) return existing

    const row: RoiAggregateRow = {
      source: label,
      revenue: 0,
      spend: 0,
      profit: 0,
      roi: 0,
      dealCount: 0,
    }
    roiMap.set(key, row)
    return row
  }

  for (const deal of wonDeals) {
    const resolved = resolveSource(
      {
        leadSourceId: deal.leadSourceId,
        utmSource: deal.utmSource,
        contactLeadSourceId: deal.contact?.leadSourceId ?? null,
        provider: deal.contact?.identities[0]?.provider ?? null,
      },
      sourceById,
      sourceBySlug,
      sourceByName,
    )

    const aggregate = ensureRoiRow(resolved.key, resolved.label)
    visibleSourceKeys.add(resolved.key)
    aggregate.revenue += (deal.valueCents || 0) / 100
    aggregate.dealCount += 1
  }

  for (const row of spendGroups as MarketingSpendGroupRow[]) {
    const resolved = resolveWithUtmOnly(row.utmSource, sourceBySlug, sourceByName)
    if (!canViewAllDeals && !visibleSourceKeys.has(resolved.key)) {
      continue
    }
    const aggregate = ensureRoiRow(resolved.key, resolved.label)
    aggregate.spend += (row._sum.amountCents || 0) / 100
  }

  const roiData = Array.from(roiMap.values())
    .map((row) => {
      const profit = row.revenue - row.spend
      const roi = row.spend > 0 ? (profit / row.spend) * 100 : 0
      return {
        ...row,
        profit: Math.round(profit * 100) / 100,
        roi: Math.round(roi * 100) / 100,
        revenue: Math.round(row.revenue * 100) / 100,
        spend: Math.round(row.spend * 100) / 100,
      }
    })
    .sort((a, b) => b.revenue - a.revenue)

  const leadMap = new Map<string, { source: string; leadCount: number; dealCount: number }>()
  const ensureLeadRow = (key: string, label: string) => {
    const existing = leadMap.get(key)
    if (existing) return existing
    const row = { source: label, leadCount: 0, dealCount: 0 }
    leadMap.set(key, row)
    return row
  }

  for (const lead of leads) {
    const resolved = resolveSource(
      {
        leadSourceId: lead.leadSourceId,
        utmSource: lead.utmSource,
        contactLeadSourceId: lead.contact?.leadSourceId ?? null,
        provider: lead.contact?.identities[0]?.provider ?? null,
      },
      sourceById,
      sourceBySlug,
      sourceByName,
    )
    const aggregate = ensureLeadRow(resolved.key, resolved.label)
    aggregate.leadCount += 1
  }

  for (const deal of wonDeals) {
    const resolved = resolveSource(
      {
        leadSourceId: deal.leadSourceId,
        utmSource: deal.utmSource,
        contactLeadSourceId: deal.contact?.leadSourceId ?? null,
        provider: deal.contact?.identities[0]?.provider ?? null,
      },
      sourceById,
      sourceBySlug,
      sourceByName,
    )
    const aggregate = ensureLeadRow(resolved.key, resolved.label)
    aggregate.dealCount += 1
  }

  const totalLeadCount = Array.from(leadMap.values()).reduce((sum, row) => sum + row.leadCount, 0)
  const totalDealCount = Array.from(leadMap.values()).reduce((sum, row) => sum + row.dealCount, 0)
  const denominator = totalLeadCount > 0 ? totalLeadCount : totalDealCount

  const leadSourceData: LeadSourceAggregateRow[] = Array.from(leadMap.values())
    .map((row) => {
      const baseValue = totalLeadCount > 0 ? row.leadCount : row.dealCount
      const percentage = denominator > 0 ? (baseValue / denominator) * 100 : 0
      return {
        source: row.source,
        leadCount: row.leadCount,
        dealCount: row.dealCount,
        percentage: Math.round(percentage * 100) / 100,
      }
    })
    .sort((a, b) => {
      const aValue = totalLeadCount > 0 ? a.leadCount : a.dealCount
      const bValue = totalLeadCount > 0 ? b.leadCount : b.dealCount
      return bValue - aValue
    })

  return NextResponse.json({
    roiData,
    leadSourceData,
    leadSourceMode: totalLeadCount > 0 ? "lead" : "deal",
  })
}
