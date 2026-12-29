'use client'

import React from 'react'
import { DashboardStatsRow } from './DashboardStatsRow'
import {
  ConversionFunnelWidget,
  DashboardEmployeePresenceHeatmap,
  PipelineDistributionWidget,
  LeadSourcesWidget,
  SalesActivityWidget,
  TopDealsWidget,
  DashboardTaskCalendar,
  ManagerPerformanceWidget,
  BranchPerformanceWidget,
  TargetVsActualWidget,
} from './widgets'
import { DashboardStatsResponse, PipelineStats, SourceStats } from './types'

// Chart color palette
const CHART_COLORS = [
  'var(--primary)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  '#38BDF8',
]

interface WidgetRendererProps {
  stats: DashboardStatsResponse | null
  period: string
  pipelineId: string
  /** 'all' yoki filial id'si — alohida yuklanadigan widgetlar uchun */
  branchId?: string
  userDisplayName: string
  navigateToDeals: (filters: Record<string, string>) => void
}

type FunnelWidgetData = {
  stageId?: string
  stageName: string
  count: number
  stageColor: string
  conversionRate?: number
  dropOffRate?: number
}

function prepareSourceChartData(pipelines: PipelineStats[]) {
  return (pipelines ?? []).map((p, i) => ({
    name: p?.pipelineName ?? 'Noma\'lum',
    value: p?.dealCount ?? 0,
    fill: CHART_COLORS[i % CHART_COLORS.length]
  }))
}

function prepareLeadSourceChartData(leadSources: SourceStats[]) {
  return (leadSources ?? []).map((s, i) => ({
    name: s?.name ?? 'Noma\'lum',
    value: s?.dealCount ?? 0,
    fill: CHART_COLORS[i % CHART_COLORS.length]
  }))
}

function decorateFunnelData(stages: FunnelWidgetData[]): FunnelWidgetData[] {
  let previousCount: number | null = null

  return stages.map((stage) => {
    const currentCount = stage.count ?? 0
    const conversionRate =
      previousCount != null && previousCount > 0
        ? Number(((currentCount / previousCount) * 100).toFixed(1))
        : undefined
    const dropOffRate =
      previousCount != null && previousCount > 0
        ? Number((((previousCount - currentCount) / previousCount) * 100).toFixed(1))
        : undefined

    previousCount = currentCount

    return {
      ...stage,
      conversionRate,
      dropOffRate,
    }
  })
}

function prepareFunnelData(pipelines: PipelineStats[], pipelineId: string) {
  if (pipelineId !== 'all') {
    const selectedPipelineStats = pipelines?.find((p) => p.pipelineId === pipelineId)
    const selectedStages = (selectedPipelineStats?.stages ?? []).map((stage) => ({
      stageId: stage?.stageId ?? '',
      stageName: stage?.stageName ?? 'Noma\'lum',
      count: stage?.count ?? 0,
      stageColor: stage?.stageColor ?? '#888',
    }))

    return decorateFunnelData(selectedStages)
  }

  const aggregatedStages = new Map<string, { stageName: string; stageColor: string; stageOrder: number; count: number }>()

  for (const pipeline of pipelines ?? []) {
    for (const stage of pipeline.stages ?? []) {
      const stageName = stage?.stageName ?? 'Noma\'lum'
      const stageOrder = stage?.stageOrder ?? Number.MAX_SAFE_INTEGER
      const key = `${stageOrder}:${stageName}`
      const current = aggregatedStages.get(key)

      if (current) {
        current.count += stage?.count ?? 0
        continue
      }

      aggregatedStages.set(key, {
        stageName,
        stageColor: stage?.stageColor ?? '#888',
        stageOrder,
        count: stage?.count ?? 0,
      })
    }
  }

  const mergedStages = Array.from(aggregatedStages.values())
    .sort((left, right) => left.stageOrder - right.stageOrder || left.stageName.localeCompare(right.stageName))
    .map((stage) => ({
      stageName: stage.stageName,
      count: stage.count,
      stageColor: stage.stageColor,
    }))

  return decorateFunnelData(mergedStages)
}

export function renderWidget(
  id: string,
  { stats, period, pipelineId, branchId, userDisplayName, navigateToDeals }: WidgetRendererProps
): React.ReactNode {
  const totalDealsValue = stats?.totalOpenValueCents ?? 0

  switch (id) {
    case 'row1_stats':
      return (
        <DashboardStatsRow
          stats={stats}
          period={period}
          userDisplayName={userDisplayName}
          navigateToDeals={navigateToDeals}
        />
      )
    case 'conversion_funnel': {
      const funnelData = prepareFunnelData(stats?.pipelines ?? [], pipelineId)
      return (
        <ConversionFunnelWidget
          data={funnelData}
          onClickStage={
            pipelineId !== 'all'
              ? (stageId) => navigateToDeals({ stageId, showClosed: 'true' })
              : undefined
          }
        />
      )
    }
    case 'employee_presence_heatmap':
      return (
        <DashboardEmployeePresenceHeatmap branchId={branchId} />
      )
    case 'pipeline_distribution':
      return (
        <PipelineDistributionWidget
          data={prepareSourceChartData(stats?.pipelines ?? [])}
        />
      )
    case 'lead_sources':
      return (
        <LeadSourcesWidget
          data={prepareLeadSourceChartData(stats?.leadSources ?? [])}
        />
      )
    case 'top_deals':
      return (
        <TopDealsWidget
          currency={stats?.currency}
          deals={stats?.topDeals || []}
          onClickDeal={(id) => navigateToDeals({ id })}
        />
      )
    case 'task_calendar':
      return (
        <DashboardTaskCalendar branchId={branchId} />
      )
    case 'sales_activity':
      return (
        <SalesActivityWidget
          forecast={stats?.forecast ?? []}
          leadSourcesData={prepareLeadSourceChartData(stats?.leadSources ?? [])}
          pipelineDistributionData={prepareSourceChartData(stats?.pipelines ?? [])}
          totalDealsValue={totalDealsValue}
          currency={stats?.currency}
        />
      )
    case 'manager_performance':
      return (
        <ManagerPerformanceWidget
          currency={stats?.currency}
          managers={stats?.managers || []}
          onClickManager={(ownerId) => navigateToDeals({ ownerId, showClosed: 'false', dateField: 'createdAt' })}
        />
      )
    case 'branch_performance':
      return (
        <BranchPerformanceWidget branches={stats?.branches ?? []} currency={stats?.currency} />
      )
    case 'target_vs_actual':
      return (
        <TargetVsActualWidget stats={stats?.targetStats || null} currency={stats?.currency} />
      )
    default:
      return null
  }
}

// Widget layout configurations
export const WIDGET_SPANS: Record<string, string> = {
  row1_stats: 'col-span-2 md:col-span-2 lg:col-span-12',
  conversion_funnel: 'col-span-2 md:col-span-1 lg:col-span-6',
  employee_presence_heatmap: 'col-span-2 md:col-span-1 lg:col-span-6',
  pipeline_distribution: 'col-span-2 md:col-span-1 lg:col-span-4',
  lead_sources: 'col-span-2 md:col-span-1 lg:col-span-4',
  task_calendar: 'col-span-2 md:col-span-1 lg:col-span-4',
  top_deals: 'col-span-2 md:col-span-1 lg:col-span-5',
  sales_activity: 'col-span-2 md:col-span-2 lg:col-span-8',
  manager_performance: 'col-span-2 md:col-span-1 lg:col-span-3',
  branch_performance: 'col-span-2 md:col-span-1 lg:col-span-3',
  target_vs_actual: 'col-span-2 md:col-span-2 lg:col-span-4',
}
