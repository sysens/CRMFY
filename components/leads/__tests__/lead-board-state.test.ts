import { describe, expect, it } from 'vitest'

import {
  appendLeadColumnPage,
  applyLeadCardUpdate,
  applyLeadColumnTotals,
  buildLeadBoardColumns,
  commitLeadColumnMove,
  loadAllLeadBoardColumns,
  returnLeadToColumn,
  type LeadBoardColumn,
  type LeadBoardStatusMeta,
} from '../lead-board-state'

interface TestLead {
  id: string
  status: string
  title?: string
}

const statuses: LeadBoardStatusMeta[] = [
  { id: 'NEW', name: 'Yangi', color: '#3b82f6', total: 3, hasMore: true, nextCursor: 'c-new' },
  { id: 'CONTACTED', name: 'Aloqa', color: '#f59e0b', total: 1, hasMore: false, nextCursor: null },
  { id: 'CONVERTED', name: "Bitimga o'tdi", color: '#8b5cf6', total: 0, hasMore: false, nextCursor: null, isConversion: true },
]

function board(): LeadBoardColumn<TestLead>[] {
  return buildLeadBoardColumns<TestLead>(statuses, [
    { id: 'a', status: 'NEW' },
    { id: 'b', status: 'NEW' },
    { id: 'c', status: 'CONTACTED' },
  ])
}

function summary(columns: LeadBoardColumn<TestLead>[]) {
  return columns.map((column) => ({
    id: column.id,
    ids: column.leads.map((lead) => lead.id),
    total: column.total,
  }))
}

describe('buildLeadBoardColumns', () => {
  it('maps server pagination metadata onto columns', () => {
    const columns = board()
    expect(summary(columns)).toEqual([
      { id: 'NEW', ids: ['a', 'b'], total: 3 },
      { id: 'CONTACTED', ids: ['c'], total: 1 },
      { id: 'CONVERTED', ids: [], total: 0 },
    ])
    expect(columns[0].hasMore).toBe(true)
    expect(columns[0].nextCursor).toBe('c-new')
    expect(columns[1].hasMore).toBe(false)
    expect(columns[2].isConversion).toBe(true)
  })

  it('falls back to loaded count and CONVERTED id when metadata is missing', () => {
    const columns = buildLeadBoardColumns<TestLead>(
      [
        { id: 'NEW', name: 'Yangi', color: '#000' },
        { id: 'CONVERTED', name: 'Bitim', color: '#000' },
      ],
      [{ id: 'a', status: 'NEW' }, { id: 'a', status: 'NEW' }]
    )
    expect(columns[0].total).toBe(1)
    expect(columns[0].leads).toHaveLength(1)
    expect(columns[0].hasMore).toBe(false)
    expect(columns[1].isConversion).toBe(true)
  })

  it('does not report hasMore without a cursor', () => {
    const [column] = buildLeadBoardColumns<TestLead>(
      [{ id: 'NEW', name: 'Yangi', color: '#000', total: 10, hasMore: true, nextCursor: null }],
      []
    )
    expect(column.hasMore).toBe(false)
    expect(column.nextCursor).toBeNull()
  })
})

describe('loadAllLeadBoardColumns', () => {
  const firstPage = {
    statuses,
    leads: [
      { id: 'a', status: 'NEW' },
      { id: 'b', status: 'NEW' },
      { id: 'c', status: 'CONTACTED' },
    ],
  }

  it('follows the cursor of every column until its last page', async () => {
    const requests: Record<string, string>[] = []
    const columns = await loadAllLeadBoardColumns<TestLead>(async (params) => {
      requests.push(params)
      if (!params.cursor) return firstPage
      const isLast = params.cursor === 'c-new-2'
      return {
        statuses: [{ ...statuses[0], total: 4, hasMore: !isLast, nextCursor: isLast ? null : 'c-new-2' }],
        leads: [{ id: isLast ? 'e' : 'd', status: 'NEW' }],
      }
    })

    expect(requests).toEqual([
      {},
      { status: 'NEW', cursor: 'c-new' },
      { status: 'NEW', cursor: 'c-new-2' },
    ])
    expect(summary(columns)).toEqual([
      { id: 'NEW', ids: ['a', 'b', 'd', 'e'], total: 4 },
      { id: 'CONTACTED', ids: ['c'], total: 1 },
      { id: 'CONVERTED', ids: [], total: 0 },
    ])
  })

  it('rejects instead of returning a partial list when a column page is missing', async () => {
    await expect(
      loadAllLeadBoardColumns<TestLead>(async (params) =>
        params.cursor ? { statuses: [], leads: [] } : firstPage
      )
    ).rejects.toThrow()
  })
})

describe('appendLeadColumnPage', () => {
  it('appends the next page, dedupes ids across the board and updates cursor', () => {
    const columns = appendLeadColumnPage(
      board(),
      'NEW',
      { id: 'NEW', name: 'Yangi', color: '#000', total: 4, hasMore: false, nextCursor: null },
      [
        { id: 'b', status: 'NEW' },
        { id: 'c', status: 'NEW' },
        { id: 'd', status: 'NEW' },
      ]
    )
    expect(summary(columns)[0]).toEqual({ id: 'NEW', ids: ['a', 'b', 'd'], total: 4 })
    expect(columns[0].hasMore).toBe(false)
    expect(columns[0].nextCursor).toBeNull()
    expect(summary(columns)[1]).toEqual({ id: 'CONTACTED', ids: ['c'], total: 1 })
  })

  it('stops pagination when the server omits the column metadata', () => {
    const columns = appendLeadColumnPage(board(), 'NEW', undefined, [])
    expect(columns[0].hasMore).toBe(false)
    expect(columns[0].total).toBe(3)
  })
})

describe('applyLeadCardUpdate', () => {
  it('replaces a card in place when it stays in the same column', () => {
    const columns = applyLeadCardUpdate(board(), 'b', { id: 'b', status: 'NEW', title: 'yangilandi' })
    expect(summary(columns)[0]).toEqual({ id: 'NEW', ids: ['a', 'b'], total: 3 })
    expect(columns[0].leads[1].title).toBe('yangilandi')
  })

  it('moves a card to the top of its new column and adjusts totals', () => {
    const columns = applyLeadCardUpdate(board(), 'b', { id: 'b', status: 'CONTACTED' }, 'NEW')
    expect(summary(columns)).toEqual([
      { id: 'NEW', ids: ['a'], total: 2 },
      { id: 'CONTACTED', ids: ['b', 'c'], total: 2 },
      { id: 'CONVERTED', ids: [], total: 0 },
    ])
  })

  it('removes a card that is no longer visible', () => {
    const columns = applyLeadCardUpdate(board(), 'c', null)
    expect(summary(columns)[1]).toEqual({ id: 'CONTACTED', ids: [], total: 0 })
  })

  it('inserts a new card at the top of its column', () => {
    const columns = applyLeadCardUpdate(board(), 'z', { id: 'z', status: 'CONTACTED' })
    expect(summary(columns)[1]).toEqual({ id: 'CONTACTED', ids: ['z', 'c'], total: 2 })
  })

  it('ignores an unchanged card that lives in a not-yet-loaded page', () => {
    const before = board()
    const columns = applyLeadCardUpdate(before, 'x', { id: 'x', status: 'NEW' }, 'NEW')
    expect(columns).toBe(before)
  })

  it('is a no-op for unknown cards without a visible column', () => {
    const before = board()
    expect(applyLeadCardUpdate(before, 'x', null)).toBe(before)
    expect(applyLeadCardUpdate(before, 'x', { id: 'x', status: 'MISSING' })).toBe(before)
  })

  it('drops the local copy when the card moved to a column that is not on the board', () => {
    const columns = applyLeadCardUpdate(board(), 'a', { id: 'a', status: 'MISSING' }, 'NEW')
    expect(summary(columns)[0]).toEqual({ id: 'NEW', ids: ['b'], total: 2 })
  })
})

describe('commitLeadColumnMove', () => {
  it('adjusts totals when dragOver already moved the card', () => {
    const dragged = board().map((column) => {
      if (column.id === 'NEW') return { ...column, leads: column.leads.filter((lead) => lead.id !== 'a') }
      if (column.id === 'CONTACTED') return { ...column, leads: [...column.leads, { id: 'a', status: 'CONTACTED' }] }
      return column
    })
    const columns = commitLeadColumnMove(dragged, 'a', 'NEW', 'CONTACTED')
    expect(summary(columns)).toEqual([
      { id: 'NEW', ids: ['b'], total: 2 },
      { id: 'CONTACTED', ids: ['c', 'a'], total: 2 },
      { id: 'CONVERTED', ids: [], total: 0 },
    ])
  })

  it('moves the card itself when dragOver did not', () => {
    const columns = commitLeadColumnMove(board(), 'a', 'NEW', 'CONTACTED')
    expect(summary(columns).slice(0, 2)).toEqual([
      { id: 'NEW', ids: ['b'], total: 2 },
      { id: 'CONTACTED', ids: ['a', 'c'], total: 2 },
    ])
    expect(columns[1].leads[0].status).toBe('CONTACTED')
  })

  it('keeps totals stable when followed by a realtime refresh of the same card', () => {
    const committed = commitLeadColumnMove(board(), 'a', 'NEW', 'CONTACTED')
    const refreshed = applyLeadCardUpdate(committed, 'a', { id: 'a', status: 'CONTACTED' }, 'NEW')
    expect(summary(refreshed).slice(0, 2)).toEqual([
      { id: 'NEW', ids: ['b'], total: 2 },
      { id: 'CONTACTED', ids: ['a', 'c'], total: 2 },
    ])
  })
})

describe('applyLeadColumnTotals', () => {
  it('takes totals from the server without touching the loaded cards', () => {
    const columns = applyLeadColumnTotals(board(), [
      { id: 'NEW', name: 'Yangi', color: '#000', total: 2 },
      { id: 'CONTACTED', name: 'Aloqa', color: '#000', total: 5 },
    ])
    expect(summary(columns)).toEqual([
      { id: 'NEW', ids: ['a', 'b'], total: 2 },
      { id: 'CONTACTED', ids: ['c'], total: 5 },
      { id: 'CONVERTED', ids: [], total: 0 },
    ])
  })
})

describe('returnLeadToColumn', () => {
  it('puts back only the dragged card and keeps later changes of other cards', () => {
    const origin = { leadId: 'a', columnId: 'NEW', index: 0 }
    const movedOther = commitLeadColumnMove(commitLeadColumnMove(board(), 'a', 'NEW', 'CONTACTED'), 'b', 'NEW', 'CONTACTED')
    const columns = returnLeadToColumn(movedOther, origin)

    expect(columns[0].leads).toEqual([{ id: 'a', status: 'NEW' }])
    expect(columns[1].leads.map((lead) => lead.id)).toEqual(['b', 'c'])
  })

  it('changes nothing when the card is in place or already gone', () => {
    const columns = board()
    expect(returnLeadToColumn(columns, { leadId: 'b', columnId: 'NEW', index: 1 })).toBe(columns)
    expect(returnLeadToColumn(columns, { leadId: 'x', columnId: 'NEW', index: 0 })).toBe(columns)
  })
})
