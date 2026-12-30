/**
 * Lidlar kanban doskasi uchun sof (pure) holat yordamchilari.
 *
 * - server javobini (statuses + leads) ustunlarga aylantirish;
 * - bitta ustunning keyingi sahifasini qo'shish (id bo'yicha dublikatsiz);
 * - eksport uchun barcha ustunlarni oxirgi sahifasigacha yig'ish;
 * - realtime hodisadan keyin bitta kartani lokal yangilash (jami sonlarni +1/-1);
 * - drag-and-drop orqali muvaffaqiyatli ko'chirilgan kartani yakunlash.
 */

/** Default "Bitimga o'tdi" bosqichining normallashtirilgan id'si. */
export const LEAD_CONVERSION_STAGE_ID = 'CONVERTED'

export interface LeadBoardStatusMeta {
  id: string
  name: string
  color: string
  isCustom?: boolean
  order?: number
  /** Serverdagi ushbu ustundagi lidlar soni */
  total?: number
  hasMore?: boolean
  nextCursor?: string | null
  /** Default CONVERTED ("Bitimga o'tdi") ustuni uchun true */
  isConversion?: boolean
}

export interface LeadBoardCardBase {
  id: string
  status: string
}

export interface LeadBoardColumn<TLead extends LeadBoardCardBase> {
  id: string
  title: string
  color: string
  isCustom: boolean
  order: number
  leads: TLead[]
  total: number
  hasMore: boolean
  nextCursor: string | null
  isConversion: boolean
}

function normalizeColumnTotal(total: number | undefined, loadedCount: number): number {
  if (typeof total !== 'number' || !Number.isFinite(total)) return loadedCount
  return Math.max(Math.trunc(total), loadedCount)
}

function resolveHasMore(meta: Pick<LeadBoardStatusMeta, 'hasMore' | 'nextCursor'> | undefined): boolean {
  if (!meta || !meta.hasMore) return false
  return typeof meta.nextCursor === 'string' && meta.nextCursor.length > 0
}

export function buildLeadBoardColumns<TLead extends LeadBoardCardBase>(
  statuses: LeadBoardStatusMeta[],
  leads: TLead[]
): LeadBoardColumn<TLead>[] {
  const leadsByStatus = new Map<string, TLead[]>()
  const seenLeadIds = new Set<string>()
  for (const lead of leads) {
    if (seenLeadIds.has(lead.id)) continue
    seenLeadIds.add(lead.id)
    const bucket = leadsByStatus.get(lead.status)
    if (bucket) {
      bucket.push(lead)
    } else {
      leadsByStatus.set(lead.status, [lead])
    }
  }

  return statuses.map((status, index) => {
    const columnLeads = leadsByStatus.get(status.id) ?? []
    const hasMore = resolveHasMore(status)
    return {
      id: status.id,
      title: status.name,
      color: status.color,
      isCustom: Boolean(status.isCustom),
      order: status.order ?? index,
      leads: columnLeads,
      total: normalizeColumnTotal(status.total, columnLeads.length),
      hasMore,
      nextCursor: hasMore ? status.nextCursor ?? null : null,
      isConversion: status.isConversion ?? status.id === LEAD_CONVERSION_STAGE_ID,
    }
  })
}

/**
 * Bitta ustunning keyingi sahifasini oxiriga qo'shadi. Doskada allaqachon bor
 * (istalgan ustunda) lidlar qayta qo'shilmaydi — dnd-kit id'lari unikal bo'lishi shart.
 */
export function appendLeadColumnPage<TLead extends LeadBoardCardBase>(
  columns: LeadBoardColumn<TLead>[],
  columnId: string,
  meta: LeadBoardStatusMeta | undefined,
  pageLeads: TLead[]
): LeadBoardColumn<TLead>[] {
  const existingLeadIds = new Set<string>()
  for (const column of columns) {
    for (const lead of column.leads) existingLeadIds.add(lead.id)
  }

  return columns.map((column) => {
    if (column.id !== columnId) return column

    const appended: TLead[] = []
    for (const lead of pageLeads) {
      if (lead.status !== columnId || existingLeadIds.has(lead.id)) continue
      existingLeadIds.add(lead.id)
      appended.push(lead)
    }

    const leads = appended.length > 0 ? [...column.leads, ...appended] : column.leads
    const hasMore = resolveHasMore(meta)
    return {
      ...column,
      leads,
      total: normalizeColumnTotal(meta?.total ?? column.total, leads.length),
      hasMore,
      nextCursor: hasMore ? meta?.nextCursor ?? null : null,
    }
  })
}

/**
 * Eksport uchun barcha sahifalarni yig'adi. Istalgan sahifa olinmasa xato beradi —
 * chala ro'yxat to'liq eksportdek ko'rinmasligi kerak.
 *
 * shortcut: sahifalar ketma-ket so'raladi (production limiti daqiqasiga 120 so'rov, ya'ni ~12 000 lid),
 * bundan katta bazalar uchun serverda eksport route'i kerak bo'ladi.
 */
export async function loadAllLeadBoardColumns<TLead extends LeadBoardCardBase>(
  fetchPage: (params: Record<string, string>) => Promise<{ statuses: LeadBoardStatusMeta[]; leads: TLead[] }>
): Promise<LeadBoardColumn<TLead>[]> {
  const firstPage = await fetchPage({})
  let columns = buildLeadBoardColumns(firstPage.statuses, firstPage.leads)

  for (const { id, nextCursor } of columns) {
    let cursor = nextCursor
    while (cursor) {
      const page = await fetchPage({ status: id, cursor })
      const meta = page.statuses.find((status) => status.id === id)
      if (!meta) throw new Error('Lead column disappeared while loading')
      columns = appendLeadColumnPage(columns, id, meta, page.leads)
      cursor = resolveHasMore(meta) ? meta.nextCursor ?? null : null
    }
  }

  return columns
}

/**
 * Realtime hodisadan keyin olingan bitta kartani doskaga qo'llaydi.
 *
 * - `card === null` — lid bu doskada endi ko'rinmaydi: lokal nusxasi olib tashlanadi (-1).
 * - karta o'sha ustunda qolgan bo'lsa — joyida almashtiriladi (jami o'zgarmaydi).
 * - boshqa ustunga o'tgan bo'lsa — eski ustundan olinadi (-1), yangisining boshiga qo'yiladi (+1).
 * - lokal topilmasa va holati o'zgarmagan (`previousStatus === card.status`) bo'lsa hamda
 *   ustunda hali yuklanmagan sahifalar bo'lsa — lid o'sha yuklanmagan qismda turibdi,
 *   shuning uchun hech narsa o'zgartirilmaydi.
 *
 * Kartaning ustuni doskada bo'lmasa, karta faqat olib tashlanadi — chaqiruvchi to'liq
 * qayta yuklashni o'zi hal qiladi.
 */
export function applyLeadCardUpdate<TLead extends LeadBoardCardBase>(
  columns: LeadBoardColumn<TLead>[],
  leadId: string,
  card: TLead | null,
  previousStatus?: string | null
): LeadBoardColumn<TLead>[] {
  let sourceColumnId: string | null = null
  let sourceIndex = -1
  for (const column of columns) {
    const index = column.leads.findIndex((lead) => lead.id === leadId)
    if (index >= 0) {
      sourceColumnId = column.id
      sourceIndex = index
      break
    }
  }

  const targetStatus = card ? card.status : null
  const targetColumn =
    targetStatus !== null ? columns.find((column) => column.id === targetStatus) ?? null : null
  const isUnloadedInTarget =
    sourceColumnId === null &&
    targetColumn !== null &&
    targetColumn.hasMore &&
    previousStatus !== undefined &&
    previousStatus === targetColumn.id

  if (sourceColumnId === null && (targetColumn === null || isUnloadedInTarget)) {
    return columns
  }

  return columns.map((column) => {
    let leads = column.leads
    let total = column.total

    if (column.id === sourceColumnId) {
      leads = leads.filter((lead) => lead.id !== leadId)
      total -= 1
    }

    if (card && targetColumn && column.id === targetColumn.id) {
      leads =
        column.id === sourceColumnId
          ? [...leads.slice(0, sourceIndex), card, ...leads.slice(sourceIndex)]
          : [card, ...leads]
      total += 1
    }

    if (leads === column.leads && total === column.total) return column
    return { ...column, leads, total: Math.max(total, leads.length) }
  })
}

/** Ustunlarning jami sonini serverdagi aniq songa keltiradi, yuklangan kartalarga tegmaydi. */
export function applyLeadColumnTotals<TLead extends LeadBoardCardBase>(
  columns: LeadBoardColumn<TLead>[],
  statuses: LeadBoardStatusMeta[]
): LeadBoardColumn<TLead>[] {
  const totals = new Map(statuses.map((status) => [status.id, status.total]))
  return columns.map((column) => {
    const total = normalizeColumnTotal(totals.get(column.id) ?? column.total, column.leads.length)
    return total === column.total ? column : { ...column, total }
  })
}

export interface LeadDragOrigin {
  leadId: string
  columnId: string
  index: number
}

/**
 * Sudralgan kartani boshlang'ich joyiga qaytaradi. Faqat shu karta ko'chadi: butun doskaning
 * eski nusxasi tiklansa, shu orada boshqa kartalarda bo'lgan o'zgarishlar yo'qoladi.
 */
export function returnLeadToColumn<TLead extends LeadBoardCardBase>(
  columns: LeadBoardColumn<TLead>[],
  { leadId, columnId, index }: LeadDragOrigin
): LeadBoardColumn<TLead>[] {
  const current = columns.find((column) => column.leads.some((lead) => lead.id === leadId))
  const lead = current?.leads.find((item) => item.id === leadId)
  if (!current || !lead || !columns.some((column) => column.id === columnId)) return columns
  if (current.id === columnId && current.leads[index]?.id === leadId) return columns

  return columns.map((column) => {
    if (column.id !== columnId && column.id !== current.id) return column
    const leads = column.leads.filter((item) => item.id !== leadId)
    if (column.id === columnId) leads.splice(index, 0, { ...lead, status: columnId })
    return { ...column, leads }
  })
}

/**
 * Drag-and-drop orqali `fromColumnId` dan `toColumnId` ga o'tkazilgan lidni
 * server tasdiqlagandan keyin yakunlaydi: karta maqsad ustunda bo'lishini ta'minlaydi
 * (dragOver uni allaqachon ko'chirgan bo'lsa joyida qoladi) va jami sonlarni moslaydi.
 */
export function commitLeadColumnMove<TLead extends LeadBoardCardBase>(
  columns: LeadBoardColumn<TLead>[],
  leadId: string,
  fromColumnId: string,
  toColumnId: string
): LeadBoardColumn<TLead>[] {
  if (fromColumnId === toColumnId) return columns

  let movedLead: TLead | null = null
  let currentColumnId: string | null = null
  for (const column of columns) {
    const lead = column.leads.find((item) => item.id === leadId)
    if (lead) {
      movedLead = lead
      currentColumnId = column.id
      break
    }
  }

  return columns.map((column) => {
    let leads = column.leads
    let total = column.total

    if (column.id === currentColumnId && column.id !== toColumnId) {
      leads = leads.filter((item) => item.id !== leadId)
    }
    if (column.id === toColumnId && movedLead && currentColumnId !== toColumnId) {
      leads = [{ ...movedLead, status: toColumnId }, ...leads]
    }
    if (column.id === fromColumnId) total -= 1
    if (column.id === toColumnId) total += 1

    if (leads === column.leads && total === column.total) return column
    return { ...column, leads, total: Math.max(total, leads.length) }
  })
}
