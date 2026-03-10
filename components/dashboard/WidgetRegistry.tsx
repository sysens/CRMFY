'use client'

import React from 'react'
import { DashboardStatsRow } from './DashboardStatsRow'
import {
  ConversionFunnelWidget,
  PipelineDistributionWidget,
  LeadSourcesWidget,
  SalesActivityWidget,
  TopDealsWidget,
  ManagerPerformanceWidget,
  BranchPerformanceWidget,
  RecentActivityWidget,
  TargetVsActualWidget,
  DealDurationWidget,
  AutomationHealthWidget,
  BottomStatsWidget
} from './widgets'
import { DashboardStatsResponse, PERIOD_LABEL_MAP, PipelineStats, SourceStats } from './types'

// Chart color palette
const CHART_COLORS = ['var(--primary)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']

interface WidgetRendererProps {
  stats: DashboardStatsResponse | null
  period: string
  pipelineId: string
  navigateToDeals: (filters: Record<string, string>) => void
}

function prepareSourceChartData(pipelines: PipelineStats[]) {
  return (pipelines ?? []).map((p, i) => ({
    name: p?.pipelineName ?? 'Noma\'lum',
    value: p?.dealCount ?? 0,
    fill: CHART_COLORS[i % CHART_COLORS.length]
  }))
}

function prepareLeadSourceChartData(leadSources: SourceStats[]) {
  return (leadSources ?? []).slice(0, 5).map((s, i) => ({
    name: s?.name ?? 'Noma\'lum',
    value: s?.dealCount ?? 0,
    fill: CHART_COLORS[i % CHART_COLORS.length]
  }))
}

function prepareFunnelData(pipelines: PipelineStats[], pipelineId: string) {
  const selectedPipelineStats = pipelineId !== 'all'
    ? pipelines?.find(p => p.pipelineId === pipelineId)
    : pipelines?.[0]

  return (selectedPipelineStats?.stages ?? []).map(s => ({
    stageId: s?.stageId ?? '',
    stageName: s?.stageName ?? 'Noma\'lum',
    count: s?.count ?? 0,
    stageColor: s?.stageColor ?? '#888',
    conversionRate: s?.conversionRate,
    dropOffRate: s?.dropOffRate
  }))
}

export function renderWidget(
  id: string,
  { stats, period, pipelineId, navigateToDeals }: WidgetRendererProps
): React.ReactNode {
  const totalDealsValue = stats?.totalOpenValueCents ?? 0

  switch (id) {
    case 'row1_stats':
      return (
        <DashboardStatsRow
          stats={stats}
          period={period}
          navigateToDeals={navigateToDeals}
        />
      )
    case 'conversion_funnel':
      return (
        <ConversionFunnelWidget
          data={prepareFunnelData(stats?.pipelines ?? [], pipelineId)}
          onClickStage={(stageId) => navigateToDeals({ stageId, showClosed: 'true' })}
        />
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
          deals={stats?.topDeals || []}
          onClickDeal={(id) => navigateToDeals({ id })}
        />
      )
    case 'sales_activity':
      return (
        <SalesActivityWidget
          forecast={stats?.forecast ?? []}
          totalDealsValue={totalDealsValue}
        />
      )
    case 'manager_performance':
      return (
        <ManagerPerformanceWidget
          managers={stats?.managers || []}
          onClickManager={(ownerId) => navigateToDeals({ ownerId, showClosed: 'true' })}
        />
      )
    case 'branch_performance':
      return (
        <BranchPerformanceWidget branches={stats?.branches ?? []} />
      )
    case 'recent_activity':
      return (
        <RecentActivityWidget activities={stats?.recentActivities || []} />
      )
    case 'target_vs_actual':
      return (
        <TargetVsActualWidget stats={stats?.targetStats || null} />
      )
    case 'deal_duration':
      return (
        <DealDurationWidget avgDays={stats?.avgDealDurationDays || 0} />
      )
    case 'automation_health':
      return (
        <AutomationHealthWidget errorStats={stats?.errorStats || null} />
      )
    case 'bottom_stats':
      return (
        <BottomStatsWidget
          winRate={stats?.winRate ?? 0}
          tasks={stats?.tasks ?? null}
        />
      )
    default:
      return null
  }
}

// Widget layout configurations
export const WIDGET_SPANS: Record<string, string> = {
  row1_stats: 'col-span-2 md:col-span-2 lg:col-span-12',
  conversion_funnel: 'col-span-2 md:col-span-1 lg:col-span-4',
  pipeline_distribution: 'col-span-2 md:col-span-1 lg:col-span-4',
  lead_sources: 'col-span-2 md:col-span-1 lg:col-span-4',
  top_deals: 'col-span-2 md:col-span-1 lg:col-span-4',
  sales_activity: 'col-span-2 md:col-span-2 lg:col-span-8',
  manager_performance: 'col-span-2 md:col-span-1 lg:col-span-3',
  branch_performance: 'col-span-2 md:col-span-1 lg:col-span-3',
  recent_activity: 'col-span-2 md:col-span-1 lg:col-span-3',
  target_vs_actual: 'col-span-2 md:col-span-2 lg:col-span-6',
  deal_duration: 'col-span-1 md:col-span-1 lg:col-span-3',
  automation_health: 'col-span-2 md:col-span-2 lg:col-span-3',
  bottom_stats: 'col-span-2 md:col-span-2 lg:col-span-12',
}
