'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Plus, RefreshCw, Save, Trash, Trophy, XCircle } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

type StageType = 'normal' | 'won' | 'lost'

interface Stage {
  id: string
  name: string
  color: string
  order: number
  stageType: StageType
}

interface Pipeline {
  id: string
  name: string
  stages: Stage[]
}

const DEFAULT_STAGE_COLOR = '#3b82f6'

const STAGE_TYPE_OPTIONS: { value: StageType; label: string; description: string; icon?: React.ReactNode }[] = [
  { 
    value: 'normal', 
    label: 'Faol (Jarayon)', 
    description: 'Bitim hali yakunlanmagan, ish davom etyapti.',
  },
  { 
    value: 'won', 
    label: 'Muvaffaqiyatli yakun', 
    description: 'Bitim ijobiy natija bilan yopildi.',
    icon: <Trophy className="h-4 w-4 text-green-500" /> 
  },
  { 
    value: 'lost', 
    label: 'Muvaffaqiyatsiz yakun', 
    description: 'Bitim salbiy natija bilan yopildi.',
    icon: <XCircle className="h-4 w-4 text-red-500" /> 
  },
]

const PipelinesSettings = () => {
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [newPipelineName, setNewPipelineName] = useState('')
  const [creatingPipeline, setCreatingPipeline] = useState(false)
  const [deletingPipelineId, setDeletingPipelineId] = useState<string | null>(null)
  const [renamingPipelineId, setRenamingPipelineId] = useState<string | null>(null)
  const [pipelineNames, setPipelineNames] = useState<Record<string, string>>({})

  const [stageDrafts, setStageDrafts] = useState<Record<string, { name: string; color: string; stageType: StageType }>>({})
  const [stageEdits, setStageEdits] = useState<Record<string, { name: string; color: string; order: number; stageType: StageType }>>({})
  const [savingStageId, setSavingStageId] = useState<string | null>(null)
  const [deletingStageId, setDeletingStageId] = useState<string | null>(null)

  const hasData = useMemo(() => pipelines.length > 0, [pipelines])

  useEffect(() => {
    void loadPipelines()
  }, [])

  const normalizePipelineNames = (items: Pipeline[]) => {
    const next: Record<string, string> = {}
    items.forEach((p) => {
      next[p.id] = pipelineNames[p.id] ?? p.name
    })
    setPipelineNames(next)
  }

  const loadPipelines = async () => {
    setRefreshing(true)
    setError(null)
    try {
      const res = await fetch('/api/pipelines')
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(body.error || 'Failed to load pipelines')
      }
      setPipelines(body.pipelines || [])
      normalizePipelineNames(body.pipelines || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pipelines')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  const handleCreatePipeline = async () => {
    if (!newPipelineName.trim()) return
    setCreatingPipeline(true)
    setError(null)
    try {
      const res = await fetch('/api/pipelines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newPipelineName.trim() }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || 'Failed to create pipeline')
      }
      setNewPipelineName('')
      await loadPipelines()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create pipeline')
    } finally {
      setCreatingPipeline(false)
    }
  }

  const handleRenamePipeline = async (id: string) => {
    const nextName = pipelineNames[id]?.trim()
    if (!nextName) return
    setRenamingPipelineId(id)
    setError(null)
    try {
      const res = await fetch(`/api/pipelines/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: nextName }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || 'Failed to rename pipeline')
      }
      await loadPipelines()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename pipeline')
    } finally {
      setRenamingPipelineId(null)
    }
  }

  const handleDeletePipeline = async (id: string) => {
    setDeletingPipelineId(id)
    setError(null)
    try {
      const res = await fetch(`/api/pipelines/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || 'Failed to delete pipeline')
      }
      await loadPipelines()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete pipeline')
    } finally {
      setDeletingPipelineId(null)
    }
  }

  const handleCreateStage = async (pipelineId: string) => {
    const draft = stageDrafts[pipelineId] || { name: '', color: DEFAULT_STAGE_COLOR, stageType: 'normal' as StageType }
    if (!draft.name.trim()) return
    setSavingStageId('new')
    setError(null)
    try {
      const res = await fetch(`/api/pipelines/${pipelineId}/stages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: draft.name.trim(), color: draft.color || DEFAULT_STAGE_COLOR, stageType: draft.stageType || 'normal' }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || 'Failed to create stage')
      }
      setStageDrafts((prev) => ({ ...prev, [pipelineId]: { name: '', color: DEFAULT_STAGE_COLOR, stageType: 'normal' } }))
      await loadPipelines()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create stage')
    } finally {
      setSavingStageId(null)
    }
  }

  const handleUpdateStage = async (stage: Stage) => {
    const draft = stageEdits[stage.id] || { name: stage.name, color: stage.color, order: stage.order, stageType: stage.stageType }
    const payload: Partial<Stage> = {}
    if (draft.name.trim() && draft.name !== stage.name) payload.name = draft.name.trim()
    if (draft.color && draft.color !== stage.color) payload.color = draft.color
    if (draft.order !== stage.order) payload.order = draft.order
    if (draft.stageType && draft.stageType !== stage.stageType) payload.stageType = draft.stageType

    if (Object.keys(payload).length === 0) return

    setSavingStageId(stage.id)
    setError(null)
    try {
      const res = await fetch(`/api/stages/${stage.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || 'Failed to update stage')
      }
      await loadPipelines()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update stage')
    } finally {
      setSavingStageId(null)
    }
  }

  const handleDeleteStage = async (stageId: string) => {
    setDeletingStageId(stageId)
    setError(null)
    try {
      const res = await fetch(`/api/stages/${stageId}`, { method: 'DELETE' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || 'Failed to delete stage')
      }
      await loadPipelines()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete stage')
    } finally {
      setDeletingStageId(null)
    }
  }

  const renderStageRow = (pipelineId: string, stage: Stage) => {
    const draft = stageEdits[stage.id] || { name: stage.name, color: stage.color, order: stage.order, stageType: stage.stageType || 'normal' }
    const updating = savingStageId === stage.id
    const deleting = deletingStageId === stage.id

    return (
      <div key={stage.id} className="rounded-lg border border-border bg-muted p-3 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="h-4 w-4 rounded-full border border-border" style={{ backgroundColor: draft.color || stage.color }} />
            <div className="flex flex-col gap-1">
              <Label className="text-[10px] uppercase text-muted-foreground ml-1">Stage nomi</Label>
              <Input
                value={draft.name}
                onChange={(e) => setStageEdits((prev) => ({ ...prev, [stage.id]: { ...draft, name: e.target.value } }))}
                className="w-48"
                placeholder="Stage name"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-[10px] uppercase text-muted-foreground ml-1">Rang</Label>
              <input
                type="color"
                aria-label="Stage color"
                value={draft.color || DEFAULT_STAGE_COLOR}
                onChange={(e) => setStageEdits((prev) => ({ ...prev, [stage.id]: { ...draft, color: e.target.value } }))}
                className="h-10 w-12 rounded border border-border bg-background cursor-pointer"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-[10px] uppercase text-muted-foreground ml-1">Tartib</Label>
              <Input
                type="number"
                value={draft.order}
                onChange={(e) => setStageEdits((prev) => ({ ...prev, [stage.id]: { ...draft, order: Number(e.target.value) } }))}
                className="w-20"
                placeholder="Order"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-[10px] uppercase text-muted-foreground ml-1">Kategoriya (Vazifasi)</Label>
              <Select
                value={draft.stageType || 'normal'}
                onValueChange={(value) => setStageEdits((prev) => ({ ...prev, [stage.id]: { ...draft, stageType: value as StageType } }))}
              >
                <SelectTrigger className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STAGE_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      <div className="flex flex-col">
                        <span className="flex items-center gap-2 font-medium">
                          {opt.icon}
                          {opt.label}
                        </span>
                        <span className="text-[10px] text-muted-foreground leading-tight">
                          {opt.description}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end gap-2 pt-5">
              <Button
                size="sm"
                onClick={() => void handleUpdateStage(stage)}
                disabled={updating || deleting}
              >
                {updating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}<span className="ml-2">Saqlash</span>
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => void handleDeleteStage(stage.id)}
                disabled={updating || deleting}
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash className="h-4 w-4" />}<span className="ml-2">O'chirish</span>
              </Button>
            </div>
          </div>
      </div>
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <CardTitle>Voronkalar va bosqichlar</CardTitle>
                <CardDescription>
                  Sotuv voronkalari va ularning bosqichlarini boshqarish.
                  <br />
                  <span className="text-xs text-muted-foreground mt-1 block">
                    <b>Eslatma:</b> Bosqich kategoriyasi (Faol, Won, Lost) bitimlarni filtrlash va hisobotlarni to'g'ri shakllantirish uchun xizmat qiladi.
                  </span>
                </CardDescription>
              </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void loadPipelines()} disabled={refreshing}>
                {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                <span className="ml-2">Yangilash</span>
              </Button>
            </div>
        </div>
        <div className="rounded-lg border border-border bg-muted p-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1">
            <Label htmlFor="new-pipeline">Yangi voronka</Label>
            <Input
              id="new-pipeline"
              placeholder="Voronka nomi"
              value={newPipelineName}
              onChange={(e) => setNewPipelineName(e.target.value)}
            />
          </div>
          <Button onClick={() => void handleCreatePipeline()} disabled={creatingPipeline || !newPipelineName.trim()}>
            {creatingPipeline ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span className="ml-2">Voronkani qo'shish</span>
          </Button>
        </div>
        {error && (
          <div className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && !hasData ? (
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <Loader2 className="h-4 w-4 animate-spin" /> Voronkalar yuklanmoqda...
          </div>
        ) : null}

        {!loading && !hasData ? (
          <div className="text-sm text-muted-foreground">Hozircha voronkalar yo'q. Boshlash uchun bittasini yarating.</div>
        ) : null}

        {pipelines.map((pipeline) => {
          const renameValue = pipelineNames[pipeline.id] ?? pipeline.name
          const deletingPipeline = deletingPipelineId === pipeline.id
          const renamingPipeline = renamingPipelineId === pipeline.id
          const draft = stageDrafts[pipeline.id] || { name: '', color: DEFAULT_STAGE_COLOR, stageType: 'normal' as StageType }

          return (
            <div key={pipeline.id} className="rounded-xl border border-border">
              <div className="flex flex-col gap-3 border-b border-border bg-card px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Input
                    value={renameValue}
                    onChange={(e) => setPipelineNames((prev) => ({ ...prev, [pipeline.id]: e.target.value }))}
                    className="w-60"
                  />
                  <Button
                    size="sm"
                    onClick={() => void handleRenamePipeline(pipeline.id)}
                    disabled={renamingPipeline || deletingPipeline || !renameValue.trim()}
                  >
                    {renamingPipeline ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}<span className="ml-2">Nomni saqlash</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => void handleDeletePipeline(pipeline.id)}
                    disabled={renamingPipeline || deletingPipeline}
                  >
                    {deletingPipeline ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash className="h-4 w-4" />}<span className="ml-2">O'chirish</span>
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">Ushbu voronka ichidagi bosqichlar bitimlar doskasidagi ustunlarni boshqaradi.</p>
              </div>

              <div className="space-y-3 bg-card px-4 py-4">
                <div className="space-y-2">
                  <div className="text-sm font-medium text-foreground">Bosqichlar</div>
                  <div className="space-y-2">
                    {pipeline.stages.map((stage) => renderStageRow(pipeline.id, stage))}
                    {pipeline.stages.length === 0 && (
                      <div className="text-sm text-muted-foreground">Hozircha bosqichlar yo'q. Quyida yangisini qo'shing.</div>
                    )}
                    </div>
                  </div>

                  <Separator />

                    <div className="flex flex-wrap items-end gap-3">
                      <div className="space-y-1">
                        <Label htmlFor={`stage-name-${pipeline.id}`}>Yangi bosqich nomi</Label>
                        <Input
                          id={`stage-name-${pipeline.id}`}
                          placeholder="Bosqich nomi"
                          value={draft.name}
                          onChange={(e) => setStageDrafts((prev) => ({ ...prev, [pipeline.id]: { ...draft, name: e.target.value } }))}
                          className="w-48"
                        />
                      </div>
                    <div className="space-y-1">
                      <Label htmlFor={`stage-color-${pipeline.id}`}>Rangi</Label>
                      <input
                        id={`stage-color-${pipeline.id}`}
                        type="color"
                        aria-label="Stage color"
                        value={draft.color || DEFAULT_STAGE_COLOR}
                        onChange={(e) => setStageDrafts((prev) => ({ ...prev, [pipeline.id]: { ...draft, color: e.target.value } }))}
                        className="h-10 w-14 rounded border border-border bg-background cursor-pointer"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Kategoriya</Label>
                      <Select
                        value={draft.stageType || 'normal'}
                        onValueChange={(value) => setStageDrafts((prev) => ({ ...prev, [pipeline.id]: { ...draft, stageType: value as StageType } }))}
                      >
                        <SelectTrigger className="w-44">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {STAGE_TYPE_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              <div className="flex flex-col">
                                <span className="flex items-center gap-2 font-medium">
                                  {opt.icon}
                                  {opt.label}
                                </span>
                                <span className="text-[10px] text-muted-foreground leading-tight">
                                  {opt.description}
                                </span>
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                      <Button
                        size="sm"
                        onClick={() => void handleCreateStage(pipeline.id)}
                        disabled={savingStageId === 'new' || !draft.name.trim()}
                      >
                        {savingStageId === 'new' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}<span className="ml-2">Qo'shish</span>
                      </Button>
                    </div>
                </div>
              </div>
            )
          })}
      </CardContent>
    </Card>
  )
}

export default PipelinesSettings