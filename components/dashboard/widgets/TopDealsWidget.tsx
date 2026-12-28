'use client'

import * as React from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { TopDeal } from '../types'
import { formatMoneyFromCents, useDashboardCurrency } from '../dashboard-currency'

interface TopDealsWidgetProps {
  deals: TopDeal[]
  onClickDeal: (id: string) => void
  /** Server javobidagi valyuta */
  currency?: string
}

interface DecoratedDeal {
  id: string
  name: string
  contactName: string
  stageName: string
  valueCents: number
  rank: number
  sharePercent: number
  colorClassName: string
  segmentEdgeClassName: string
  segmentFillClassName: string
}

type ColorTriplet = { dot: string; edge: string; fill: string }

const SOURCE_COLOR_MAP: Record<string, ColorTriplet> = {
  webhook:   { dot: 'bg-orange-400',  edge: 'bg-orange-500',  fill: 'bg-orange-500/20 dark:bg-orange-500/20' },
  instagram: { dot: 'bg-pink-400',    edge: 'bg-pink-500',    fill: 'bg-pink-500/20 dark:bg-pink-500/20' },
  telegram:  { dot: 'bg-sky-400',     edge: 'bg-sky-500',     fill: 'bg-sky-500/20 dark:bg-sky-500/20' },
  whatsapp:  { dot: 'bg-emerald-400', edge: 'bg-emerald-500', fill: 'bg-emerald-500/20 dark:bg-emerald-500/20' },
  facebook:  { dot: 'bg-blue-400',    edge: 'bg-blue-500',    fill: 'bg-blue-500/20 dark:bg-blue-500/20' },
  tiktok:    { dot: 'bg-fuchsia-400', edge: 'bg-fuchsia-500', fill: 'bg-fuchsia-500/20 dark:bg-fuchsia-500/20' },
  email:     { dot: 'bg-yellow-400',  edge: 'bg-yellow-500',  fill: 'bg-yellow-500/20 dark:bg-yellow-500/20' },
  form:      { dot: 'bg-violet-400',  edge: 'bg-violet-500',  fill: 'bg-violet-500/20 dark:bg-violet-500/20' },
  manual:    { dot: 'bg-teal-400',    edge: 'bg-teal-500',    fill: 'bg-teal-500/20 dark:bg-teal-500/20' },
}

const UNKNOWN_SOURCE_COLOR: ColorTriplet = {
  dot: 'bg-neutral-400',
  edge: 'bg-neutral-500',
  fill: 'bg-neutral-500/20 dark:bg-neutral-500/20',
}

function resolveSourceColor(slug?: string | null, name?: string | null): ColorTriplet {
  const key = (slug || name || '').toLowerCase().trim()
  if (!key) return UNKNOWN_SOURCE_COLOR

  // Webhook source: slug yoki name'da "webhook" mavjud bo'lsa hammasi bitta rangda
  if (key.includes('webhook')) return SOURCE_COLOR_MAP.webhook
  if (key.includes('instagram')) return SOURCE_COLOR_MAP.instagram
  if (key.includes('telegram')) return SOURCE_COLOR_MAP.telegram
  if (key.includes('whatsapp')) return SOURCE_COLOR_MAP.whatsapp
  if (key.includes('facebook')) return SOURCE_COLOR_MAP.facebook
  if (key.includes('tiktok')) return SOURCE_COLOR_MAP.tiktok
  if (key.includes('email')) return SOURCE_COLOR_MAP.email
  if (key.includes('form') || key.includes('sayt')) return SOURCE_COLOR_MAP.form
  if (key.includes('manual') || key.includes("qo'lda")) return SOURCE_COLOR_MAP.manual

  return UNKNOWN_SOURCE_COLOR
}

export function TopDealsWidget({ deals, onClickDeal, currency: responseCurrency }: TopDealsWidgetProps) {
  const workspaceCurrency = useDashboardCurrency(responseCurrency)
  const decoratedDeals = React.useMemo(() => decorateDeals(deals), [deals])
  const currencyByDealId = React.useMemo(
    () => new Map(deals.map((deal) => [deal.id, deal.currency || workspaceCurrency])),
    [deals, workspaceCurrency]
  )
  const formatCurrency = (deal: { id: string; valueCents: number }) =>
    formatMoneyFromCents(deal.valueCents, currencyByDealId.get(deal.id) ?? workspaceCurrency)
  const formatCompactCurrency = (deal: { id: string; valueCents: number }) =>
    formatMoneyFromCents(deal.valueCents, currencyByDealId.get(deal.id) ?? workspaceCurrency, { compact: true })

  return (
    <Card className="h-full min-h-120 overflow-hidden border-border/70 font-mono text-neutral-950 dark:text-neutral-50 bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm">
      <CardContent className="flex h-full min-h-0 flex-col p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">Eng yaxshi ochiq bitimlar</h3>
          <span className="shrink-0 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">Ko'rish</span>
        </div>

        <div className="mt-5 flex h-12 overflow-hidden rounded-sm bg-neutral-200/45 dark:bg-neutral-800/45 dark:bg-neutral-950/35">
          {decoratedDeals.length > 0 ? (
            decoratedDeals.map((deal) => (
              <div
                className="relative h-full overflow-hidden border-r border-card/80 last:border-r-0 dark:border-neutral-900"
                key={deal.id}
                style={{ width: `${Math.max(4, deal.sharePercent)}%` }}
                title={`${deal.name}: ${formatCurrency(deal)}`}
              >
                <span className={cn('absolute inset-0', deal.segmentFillClassName)} />
                <span className={cn('absolute inset-y-0 left-0 w-0.5', deal.segmentEdgeClassName)} />
              </div>
            ))
          ) : (
            <div className="h-full w-full bg-neutral-200/20 dark:bg-neutral-800/20" />
          )}
        </div>

        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_74px_42px_78px] gap-2 border-b border-border/70 pb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
          <span>Nomi</span>
          <span className="text-right">Ulush</span>
          <span className="text-right">O'rin</span>
          <span className="text-right">Summa</span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {decoratedDeals.map((deal) => (
            <button
              className="grid w-full grid-cols-[minmax(0,1fr)_74px_42px_78px] items-center gap-2 border-b border-border/45 py-2.5 text-left transition hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50 dark:hover:bg-neutral-50/[0.04]"
              key={deal.id}
              onClick={() => onClickDeal(deal.id)}
              type="button"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', deal.colorClassName)} />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-neutral-950 dark:text-neutral-50">{deal.name}</div>
                  <div className="truncate text-[10px] text-neutral-500 dark:text-neutral-400">
                    {deal.contactName} / {deal.stageName}
                  </div>
                </div>
              </div>
              <span className="text-right text-xs font-semibold text-neutral-950 dark:text-neutral-50">{Math.round(deal.sharePercent)}%</span>
              <span className="text-right text-xs font-semibold text-neutral-950 dark:text-neutral-50">{deal.rank}</span>
              <span className="flex items-center justify-end gap-1 text-xs font-semibold text-emerald-500 dark:text-emerald-400">
                {deal.rank <= 3 ? (
                  <ArrowUpRight className="h-3 w-3" />
                ) : (
                  <ArrowDownRight className="h-3 w-3 text-rose-400" />
                )}
                {formatCompactCurrency(deal)}
              </span>
            </button>
          ))}

          {decoratedDeals.length === 0 ? (
            <div className="flex h-40 items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
              Ochiq bitimlar topilmadi.
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

const TOP_DEALS_LIMIT = 7

function decorateDeals(deals: TopDeal[]): DecoratedDeal[] {
  const sortedDeals = [...deals]
    .sort((left, right) => right.valueCents - left.valueCents)
    .slice(0, TOP_DEALS_LIMIT)
  const totalValue = sortedDeals.reduce((sum, deal) => sum + deal.valueCents, 0)

  return sortedDeals.map((deal, index) => {
    const colors = resolveSourceColor(deal.leadSourceSlug, deal.leadSourceName)

    return {
      id: deal.id,
      name: deal.name || 'Nomsiz bitim',
      contactName: deal.contactName || "Noma'lum",
      stageName: deal.stageName || '-',
      valueCents: deal.valueCents,
      rank: index + 1,
      sharePercent: totalValue > 0 ? (deal.valueCents / totalValue) * 100 : 0,
      colorClassName: colors.dot,
      segmentEdgeClassName: colors.edge,
      segmentFillClassName: colors.fill,
    }
  })
}

