import { describe, it, expect } from 'vitest'

type Deal = {
  id: string
  title: string
  stageId: string
  value?: number | null
}

type Stage = {
  id: string
  name: string
  order: number
}

type KanbanColumn = {
  stageId: string
  stageName: string
  deals: Deal[]
  count: number
  totalValue: number
}

function groupDealsByStage(deals: Deal[], stages: Stage[]): KanbanColumn[] {
  const stageMap = new Map<string, KanbanColumn>()
  
  for (const stage of stages) {
    stageMap.set(stage.id, {
      stageId: stage.id,
      stageName: stage.name,
      deals: [],
      count: 0,
      totalValue: 0,
    })
  }
  
  for (const deal of deals) {
    const column = stageMap.get(deal.stageId)
    if (column) {
      column.deals.push(deal)
      column.count += 1
      column.totalValue += deal.value ?? 0
    }
  }
  
  return Array.from(stageMap.values())
    .sort((a, b) => {
      const stageA = stages.find(s => s.id === a.stageId)
      const stageB = stages.find(s => s.id === b.stageId)
      return (stageA?.order ?? 0) - (stageB?.order ?? 0)
    })
}

function calculateStageCount(deals: Deal[], stageId: string): number {
  return deals.filter(d => d.stageId === stageId).length
}

function calculateStageTotalValue(deals: Deal[], stageId: string): number {
  return deals
    .filter(d => d.stageId === stageId)
    .reduce((sum, d) => sum + (d.value ?? 0), 0)
}

function calculatePipelineTotalValue(deals: Deal[]): number {
  return deals.reduce((sum, d) => sum + (d.value ?? 0), 0)
}

function moveDealToStage(deal: Deal, newStageId: string): Deal {
  return { ...deal, stageId: newStageId }
}

describe('Deal Kanban Grouping', () => {
  const stages: Stage[] = [
    { id: 'stage_1', name: 'New', order: 1 },
    { id: 'stage_2', name: 'Qualified', order: 2 },
    { id: 'stage_3', name: 'Won', order: 3 },
  ]
  
  const deals: Deal[] = [
    { id: 'deal_1', title: 'Deal A', stageId: 'stage_1', value: 1000 },
    { id: 'deal_2', title: 'Deal B', stageId: 'stage_1', value: 2000 },
    { id: 'deal_3', title: 'Deal C', stageId: 'stage_2', value: 5000 },
    { id: 'deal_4', title: 'Deal D', stageId: 'stage_3', value: 10000 },
  ]
  
  it('should group deals by stage', () => {
    const columns = groupDealsByStage(deals, stages)
    
    expect(columns).toHaveLength(3)
    expect(columns[0].stageId).toBe('stage_1')
    expect(columns[0].deals).toHaveLength(2)
    expect(columns[1].stageId).toBe('stage_2')
    expect(columns[1].deals).toHaveLength(1)
    expect(columns[2].stageId).toBe('stage_3')
    expect(columns[2].deals).toHaveLength(1)
  })
  
  it('should calculate correct count per stage', () => {
    const columns = groupDealsByStage(deals, stages)
    
    expect(columns[0].count).toBe(2)
    expect(columns[1].count).toBe(1)
    expect(columns[2].count).toBe(1)
  })
  
  it('should calculate correct total value per stage', () => {
    const columns = groupDealsByStage(deals, stages)
    
    expect(columns[0].totalValue).toBe(3000)
    expect(columns[1].totalValue).toBe(5000)
    expect(columns[2].totalValue).toBe(10000)
  })
  
  it('should sort stages by order', () => {
    const unorderedStages: Stage[] = [
      { id: 'stage_3', name: 'Won', order: 3 },
      { id: 'stage_1', name: 'New', order: 1 },
      { id: 'stage_2', name: 'Qualified', order: 2 },
    ]
    
    const columns = groupDealsByStage(deals, unorderedStages)
    
    expect(columns[0].stageId).toBe('stage_1')
    expect(columns[1].stageId).toBe('stage_2')
    expect(columns[2].stageId).toBe('stage_3')
  })
  
  it('should handle empty deals array', () => {
    const columns = groupDealsByStage([], stages)
    
    expect(columns).toHaveLength(3)
    expect(columns[0].count).toBe(0)
    expect(columns[0].totalValue).toBe(0)
  })
  
  it('should handle deals with null value', () => {
    const dealsWithNull: Deal[] = [
      { id: 'deal_1', title: 'Deal A', stageId: 'stage_1', value: null },
      { id: 'deal_2', title: 'Deal B', stageId: 'stage_1', value: 1000 },
    ]
    
    const columns = groupDealsByStage(dealsWithNull, stages)
    
    expect(columns[0].totalValue).toBe(1000)
  })
})

describe('Stage Count Calculation', () => {
  const deals: Deal[] = [
    { id: 'deal_1', title: 'Deal A', stageId: 'stage_1' },
    { id: 'deal_2', title: 'Deal B', stageId: 'stage_1' },
    { id: 'deal_3', title: 'Deal C', stageId: 'stage_2' },
  ]
  
  it('should count deals in specific stage', () => {
    expect(calculateStageCount(deals, 'stage_1')).toBe(2)
    expect(calculateStageCount(deals, 'stage_2')).toBe(1)
    expect(calculateStageCount(deals, 'stage_3')).toBe(0)
  })
})

describe('Stage Total Value Calculation', () => {
  const deals: Deal[] = [
    { id: 'deal_1', title: 'Deal A', stageId: 'stage_1', value: 1000 },
    { id: 'deal_2', title: 'Deal B', stageId: 'stage_1', value: 2000 },
    { id: 'deal_3', title: 'Deal C', stageId: 'stage_2', value: 5000 },
  ]
  
  it('should sum values for specific stage', () => {
    expect(calculateStageTotalValue(deals, 'stage_1')).toBe(3000)
    expect(calculateStageTotalValue(deals, 'stage_2')).toBe(5000)
    expect(calculateStageTotalValue(deals, 'stage_3')).toBe(0)
  })
})

describe('Pipeline Total Value Calculation', () => {
  it('should sum all deal values', () => {
    const deals: Deal[] = [
      { id: 'deal_1', title: 'Deal A', stageId: 'stage_1', value: 1000 },
      { id: 'deal_2', title: 'Deal B', stageId: 'stage_2', value: 2000 },
      { id: 'deal_3', title: 'Deal C', stageId: 'stage_3', value: 3000 },
    ]
    
    expect(calculatePipelineTotalValue(deals)).toBe(6000)
  })
  
  it('should handle deals with null values', () => {
    const deals: Deal[] = [
      { id: 'deal_1', title: 'Deal A', stageId: 'stage_1', value: 1000 },
      { id: 'deal_2', title: 'Deal B', stageId: 'stage_2', value: null },
    ]
    
    expect(calculatePipelineTotalValue(deals)).toBe(1000)
  })
  
  it('should return 0 for empty array', () => {
    expect(calculatePipelineTotalValue([])).toBe(0)
  })
})

describe('Deal Drag & Drop Stage Change', () => {
  it('should update deal stage ID', () => {
    const deal: Deal = { id: 'deal_1', title: 'Test Deal', stageId: 'stage_1', value: 1000 }
    const updated = moveDealToStage(deal, 'stage_2')
    
    expect(updated.stageId).toBe('stage_2')
    expect(updated.id).toBe('deal_1')
    expect(updated.value).toBe(1000)
  })
  
  it('should not mutate original deal', () => {
    const deal: Deal = { id: 'deal_1', title: 'Test Deal', stageId: 'stage_1' }
    moveDealToStage(deal, 'stage_2')
    
    expect(deal.stageId).toBe('stage_1')
  })
  
  it('should handle moving to same stage', () => {
    const deal: Deal = { id: 'deal_1', title: 'Test Deal', stageId: 'stage_1' }
    const updated = moveDealToStage(deal, 'stage_1')
    
    expect(updated.stageId).toBe('stage_1')
  })
})

describe('Kanban Column Updates After Drag & Drop', () => {
  const stages: Stage[] = [
    { id: 'stage_1', name: 'New', order: 1 },
    { id: 'stage_2', name: 'Qualified', order: 2 },
  ]
  
  it('should update counts after moving deal', () => {
    const initialDeals: Deal[] = [
      { id: 'deal_1', title: 'Deal A', stageId: 'stage_1', value: 1000 },
      { id: 'deal_2', title: 'Deal B', stageId: 'stage_1', value: 2000 },
    ]
    
    const initialColumns = groupDealsByStage(initialDeals, stages)
    expect(initialColumns[0].count).toBe(2)
    expect(initialColumns[1].count).toBe(0)
    
    const updatedDeals = initialDeals.map(d =>
      d.id === 'deal_1' ? moveDealToStage(d, 'stage_2') : d
    )
    
    const updatedColumns = groupDealsByStage(updatedDeals, stages)
    expect(updatedColumns[0].count).toBe(1)
    expect(updatedColumns[1].count).toBe(1)
  })
  
  it('should update total values after moving deal', () => {
    const initialDeals: Deal[] = [
      { id: 'deal_1', title: 'Deal A', stageId: 'stage_1', value: 1000 },
      { id: 'deal_2', title: 'Deal B', stageId: 'stage_1', value: 2000 },
    ]
    
    const initialColumns = groupDealsByStage(initialDeals, stages)
    expect(initialColumns[0].totalValue).toBe(3000)
    expect(initialColumns[1].totalValue).toBe(0)
    
    const updatedDeals = initialDeals.map(d =>
      d.id === 'deal_1' ? moveDealToStage(d, 'stage_2') : d
    )
    
    const updatedColumns = groupDealsByStage(updatedDeals, stages)
    expect(updatedColumns[0].totalValue).toBe(2000)
    expect(updatedColumns[1].totalValue).toBe(1000)
  })
})
