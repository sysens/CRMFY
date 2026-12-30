import type { DealColumn } from '../types'

const PERIOD_LABELS: Record<string, string> = {
  today: 'bugun',
  yesterday: 'kecha',
  last7days: 'oxirgi 7 kun',
  thisMonth: 'shu oy',
  lastMonth: "o'tgan oy",
  thisYear: 'shu yil',
}

const STATUS_LABELS: Record<string, string> = {
  open: 'jarayonda',
  won: 'yutilgan',
  lost: "yo'qotilgan",
}

/** GET /api/deals/kanban ga havoladan o'tadigan filtrlar (voronka va "Ko'rsatish" bulardan emas) */
export const URL_FILTER_KEYS = [
  'stageId',
  'ownerId',
  'branchId',
  'leadSourceId',
  'status',
  'dateField',
  'period',
  'tzOffsetMinutes',
  'startDate',
  'endDate',
]

/** Havola (masalan, dashboard kartasi) bilan qo'yilgan filtrlarning ko'rinadigan nomlari */
export function getUrlFilterLabels(params: Pick<URLSearchParams, 'get'> | null, columns: DealColumn[]): string[] {
  if (!params) return []
  const labels: string[] = []

  const stageId = params.get('stageId')
  if (stageId) labels.push(`Bosqich: ${columns.find((column) => column.id === stageId)?.title ?? 'tanlangan'}`)

  const ownerId = params.get('ownerId')
  if (ownerId) {
    const owner = columns.flatMap((column) => column.deals).find((deal) => deal.owner?.id === ownerId)?.owner
    labels.push(`Mas'ul: ${owner?.name || owner?.email || 'tanlangan xodim'}`)
  }

  if (params.get('branchId')) labels.push('Filial: tanlangan')
  if (params.get('leadSourceId')) labels.push('Manba: tanlangan')

  const status = STATUS_LABELS[params.get('status') ?? '']
  if (status) labels.push(`Holat: ${status}`)

  const period = params.get('period')
  if (period && period !== 'all') {
    const dates = [params.get('startDate'), params.get('endDate')].filter(Boolean).join(' – ')
    const field = params.get('dateField') === 'closedAt' ? 'Yopilgan' : 'Yaratilgan'
    labels.push(`${field}: ${PERIOD_LABELS[period] ?? (dates || 'tanlangan davr')}`)
  }

  return labels
}
