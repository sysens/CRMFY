export type StageType = 'normal' | 'won' | 'lost'

export interface Stage {
  id: string
  name: string
  color: string
  order: number
  stageType: StageType
}

export interface Pipeline {
  id: string
  name: string
  stages: Stage[]
}

export interface StageRow extends Stage {
  pipelineId: string
  pipelineName: string
}

export const DEFAULT_STAGE_COLOR = '#3b82f6'

export const STAGE_TYPE_OPTIONS: { value: StageType; label: string }[] = [
  { value: 'normal', label: 'Faol (Jarayon)' },
  { value: 'won', label: 'Muvaffaqiyatli yakun' },
  { value: 'lost', label: 'Muvaffaqiyatsiz yakun' },
]

export const PIPELINES_KEY = '/api/pipelines'
