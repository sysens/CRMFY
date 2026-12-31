'use client'

import { formatCurrencyValue } from '@/lib/currency'

/** `keys` — yorlig'i bir xil, lekin alohida sanaladigan guruhlar uchun (turli voronkadagi nomdosh bosqichlar) */
function countByLabel(labels: string[], keys: string[] = labels): Array<{ key: string; label: string; count: number }> {
  const groups = new Map<string, { key: string; label: string; count: number }>()
  labels.forEach((label, index) => {
    const key = keys[index]
    groups.set(key, { key, label, count: (groups.get(key)?.count ?? 0) + 1 })
  })
  return [...groups.values()]
}

/** Turli valyutalarni qo'shib bo'lmaydi: har biri alohida jamlanadi */
export function sumDealValues(rows: Array<Record<string, unknown>>): string[] {
  const totals = new Map<string, number>()
  for (const row of rows) {
    if (typeof row.valueCents !== 'number') continue
    const currency = typeof row.currency === 'string' ? row.currency : ''
    totals.set(currency, (totals.get(currency) ?? 0) + row.valueCents)
  }
  return [...totals].map(([currency, cents]) => formatCurrencyValue(cents / 100, currency || null))
}

interface ReportResultSummaryProps<Row extends Record<string, unknown>> {
  type: 'CHART' | 'SUMMARY'
  entity: string
  rows: Row[]
  /** Shartga mos barcha yozuvlar; `rows` server chegarasida kesilgan bo'lishi mumkin */
  total?: number
  formatCell: (row: Row, field: string) => string
}

/** "Grafik" va "Xulosa" turidagi hisobotning jadval ustidagi qismi */
export function ReportResultSummary<Row extends Record<string, unknown>>({
  type,
  entity,
  rows,
  total = rows.length,
  formatCell,
}: ReportResultSummaryProps<Row>) {
  const byMonth = entity === 'contacts'
  const byStage = entity === 'deals' && type === 'CHART'
  const groups = byMonth
    ? countByLabel(rows.map((row) => formatCell(row, 'createdAt').slice(0, 7))).sort((a, b) =>
        a.label.localeCompare(b.label)
      )
    : countByLabel(
        rows.map((row) => formatCell(row, byStage ? 'stage.name' : 'status')),
        byStage ? rows.map((row) => formatCell(row, 'stage.id')) : undefined
      ).sort((a, b) => b.count - a.count)
  const maxCount = Math.max(...groups.map((group) => group.count), 1)

  return (
    <section aria-label={type === 'CHART' ? 'Grafik' : 'Xulosa'} className="space-y-4 border-b border-border/70 p-4">
      {type === 'SUMMARY' ? (
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-border/60 p-3">
            <dt className="text-xs text-neutral-500 dark:text-neutral-400">Jami yozuvlar</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{total}</dd>
          </div>
          {entity === 'deals' ? (
            <div className="rounded-lg border border-border/60 p-3">
              <dt className="text-xs text-neutral-500 dark:text-neutral-400">Umumiy qiymat</dt>
              {sumDealValues(rows).map((value) => (
                <dd key={value} className="mt-1 text-xl font-semibold tabular-nums">
                  {value}
                </dd>
              ))}
            </div>
          ) : null}
        </dl>
      ) : null}

      <div>
        <h3 className="text-sm font-medium">
          {byMonth ? "Yaratilgan oyi bo'yicha" : byStage ? "Bosqich bo'yicha" : "Status bo'yicha"}
        </h3>
        <ul className="mt-3 space-y-2">
          {groups.map((group) => (
            <li key={group.key} className="flex items-center gap-3 text-sm">
              <span className="w-32 shrink-0 wrap-anywhere sm:w-48">
                {group.label}
              </span>
              <span aria-hidden className="h-4 flex-1 overflow-hidden rounded bg-neutral-200/60 dark:bg-neutral-800/60">
                <span
                  className="block h-full rounded bg-orange-500"
                  style={{ width: `${(group.count / maxCount) * 100}%` }}
                />
              </span>
              <span className="w-12 shrink-0 text-right font-medium tabular-nums">{group.count}</span>
            </li>
          ))}
        </ul>
      </div>

      {total > rows.length ? (
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          {entity === 'deals' && type === 'SUMMARY' ? 'Umumiy qiymat va taqsimot' : 'Taqsimot'} faqat eng yangi{' '}
          {rows.length} ta yozuv bo&apos;yicha hisoblandi.
        </p>
      ) : null}
    </section>
  )
}
