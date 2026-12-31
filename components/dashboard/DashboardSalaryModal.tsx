'use client'

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ArrowDown, ArrowUp, Loader2 } from 'lucide-react'
import { formatUzs } from '@/lib/currency'
import { formatUzDate } from '@/lib/shared/uz-date'

export interface SalaryAdjustmentPayload {
  id: string
  date: string
  kind: string
  amountCents: number
  description: string
}

export interface SalarySnapshot {
  configured: boolean
  currency: string
  baseMonthlyCents: number
  accruedDailyCents: number
  totalPenaltiesCents: number
  totalCommissionsCents: number
  totalBonusesCents: number
  netCurrentCents: number
  todayAdjustments: SalaryAdjustmentPayload[]
  recentAdjustments: SalaryAdjustmentPayload[]
  workStartTime: string
  workEndTime: string
}

interface DashboardSalaryModalProps {
  open: boolean
  onClose: () => void
  snapshot: SalarySnapshot | null
  loading: boolean
  currency: string
}

function formatCurrency(cents: number, currency: string): string {
  const value = cents / 100
  if (currency === 'UZS') {
    return formatUzs(value, { maximumFractionDigits: 0 })
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(value)
}

function kindLabel(kind: string): string {
  switch (kind) {
    case 'PENALTY':
      return 'Shtraf'
    case 'COMMISSION':
      return 'Komissiya'
    case 'BONUS':
      return 'Bonus'
    case 'DAILY_ACCRUAL':
      return 'Kunlik maosh'
    case 'MANUAL':
      return "Qo'lda kiritilgan"
    default:
      return kind
  }
}

export function DashboardSalaryModal({ open, onClose, snapshot, loading, currency }: DashboardSalaryModalProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Oylik maosh — bu oy</DialogTitle>
        </DialogHeader>

        {loading || !snapshot ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-neutral-500" />
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
              <SummaryCell
                label="Joriy hisob"
                value={formatCurrency(snapshot.netCurrentCents, currency)}
                tone={snapshot.netCurrentCents >= 0 ? 'positive' : 'negative'}
              />
              <SummaryCell
                label="Kunlik to'plangan"
                value={formatCurrency(snapshot.accruedDailyCents, currency)}
              />
              <SummaryCell
                label="Komissiyalar"
                value={formatCurrency(snapshot.totalCommissionsCents, currency)}
                tone="positive"
              />
              <SummaryCell
                label="Bonuslar"
                value={formatCurrency(snapshot.totalBonusesCents, currency)}
                tone={snapshot.totalBonusesCents >= 0 ? 'positive' : 'negative'}
              />
              <SummaryCell
                label="Shtraflar"
                value={formatCurrency(snapshot.totalPenaltiesCents, currency)}
                tone="negative"
              />
            </div>

            <section>
              <h3 className="mb-2 text-sm font-semibold">Bugungi o'zgarishlar</h3>
              {snapshot.todayAdjustments.length === 0 ? (
                <p className="rounded-md border border-border/60 bg-neutral-100 px-3 py-2 text-xs text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
                  Bugun hech qanday o'zgartirish kiritilmagan. Ish vaqti: {snapshot.workStartTime}–{snapshot.workEndTime}.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {snapshot.todayAdjustments.map((adj) => (
                    <AdjustmentRow key={adj.id} adj={adj} currency={currency} />
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="mb-2 text-sm font-semibold">Oxirgi o'zgarishlar (bu oy)</h3>
              {snapshot.recentAdjustments.length === 0 ? (
                <p className="rounded-md border border-border/60 bg-neutral-100 px-3 py-2 text-xs text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
                  Bu oy uchun yozuvlar yo'q.
                </p>
              ) : (
                <ul className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                  {snapshot.recentAdjustments.map((adj) => (
                    <AdjustmentRow key={adj.id} adj={adj} currency={currency} />
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function SummaryCell({
  label,
  value,
  tone = 'neutral',
}: {
  label: string
  value: string
  tone?: 'positive' | 'negative' | 'neutral'
}) {
  return (
    <div className="rounded-xl border border-border/60 bg-neutral-100/60 px-3 py-2 dark:bg-neutral-900/40">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
        {label}
      </p>
      <p
        className={
          'mt-1 text-sm font-bold tabular-nums ' +
          (tone === 'positive'
            ? 'text-emerald-500'
            : tone === 'negative'
            ? 'text-rose-500'
            : 'text-neutral-950 dark:text-neutral-50')
        }
      >
        {value}
      </p>
    </div>
  )
}

function AdjustmentRow({ adj, currency }: { adj: SalaryAdjustmentPayload; currency: string }) {
  const positive = adj.amountCents >= 0
  return (
    <li className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-neutral-50 px-3 py-2 text-sm dark:bg-neutral-950">
      <div className="flex items-center gap-2 min-w-0">
        {positive ? (
          <ArrowUp className="h-4 w-4 text-emerald-500 shrink-0" />
        ) : (
          <ArrowDown className="h-4 w-4 text-rose-500 shrink-0" />
        )}
        <div className="min-w-0">
          <div className="truncate font-medium">{adj.description}</div>
          <div className="text-[10px] text-neutral-500 dark:text-neutral-400">
            {formatUzDate(adj.date, { timeZone: 'UTC', year: true })} · {kindLabel(adj.kind)}
          </div>
        </div>
      </div>
      <span className={'font-semibold tabular-nums ' + (positive ? 'text-emerald-500' : 'text-rose-500')}>
        {positive ? '+' : ''}{formatCurrency(adj.amountCents, currency)}
      </span>
    </li>
  )
}
