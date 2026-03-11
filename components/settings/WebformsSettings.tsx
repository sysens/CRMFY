"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Copy, Loader2, Plus, RefreshCw, Save, Trash, Eye } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { api } from "@/lib/client/api"

const FIELD_TYPES = [
  { value: "text", label: "Matn" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Telefon" },
  { value: "textarea", label: "Uzun matn" },
] as const

interface PipelineStage {
  id: string
  name: string
}

interface Pipeline {
  id: string
  name: string
  stages: PipelineStage[]
}

interface WebformField {
  key: string
  label: string
  type: (typeof FIELD_TYPES)[number]["value"]
  required?: boolean
}

interface WebformListItem {
  id: string
  name: string
  enabled: boolean
  pipelineId?: string
  stageId?: string
  pipeline?: { id: string; name: string }
  stage?: { id: string; name: string }
  _count?: { submissions: number }
}

interface WebformDetail extends WebformListItem {
  fieldsJson: WebformField[]
}

interface BuilderState {
  id: string | null
  name: string
  pipelineId: string
  stageId: string
  enabled: boolean
  fields: WebformField[]
}

const DEFAULT_FIELDS: WebformField[] = [
  { key: "name", label: "Ism", type: "text", required: true },
  { key: "phone", label: "Telefon", type: "phone", required: true },
]

const defaultBuilder = (): BuilderState => ({
  id: null,
  name: "",
  pipelineId: "",
  stageId: "",
  enabled: true,
  fields: [...DEFAULT_FIELDS],
})

function getDefaultStageIdForPipeline(pipelines: Pipeline[], pipelineId: string): string {
  return pipelines.find((pipeline) => pipeline.id === pipelineId)?.stages[0]?.id || ""
}

function getDefaultBuilderState(pipelines: Pipeline[]): BuilderState {
  const firstPipelineId = pipelines[0]?.id || ""
  return {
    id: null,
    name: "",
    pipelineId: firstPipelineId,
    stageId: getDefaultStageIdForPipeline(pipelines, firstPipelineId),
    enabled: true,
    fields: [...DEFAULT_FIELDS],
  }
}

const WebformsSettings = () => {
  const { confirmAsync } = useConfirmDialog()
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [webforms, setWebforms] = useState<WebformListItem[]>([])
  const [details, setDetails] = useState<Record<string, WebformDetail & { embedSnippet?: string; iframeSnippet?: string }>>({})


  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null)

  const [builder, setBuilder] = useState<BuilderState>(defaultBuilder())
  const [error, setError] = useState<string | null>(null)
  const [envError, setEnvError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const stageOptions = useMemo(() => {
    const pipeline = pipelines.find((p) => p.id === builder.pipelineId)
    return pipeline?.stages ?? []
  }, [pipelines, builder.pipelineId])

  const loadPipelines = useCallback(async () => {
    try {
      const res = await fetch("/api/pipelines")
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Failed to load pipelines")
      setPipelines(body.pipelines || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load pipelines")
    }
  }, [])

  const loadWebforms = useCallback(async () => {
    setRefreshing(true)
    setError(null)
    setEnvError(null)
    try {
      const res = await fetch("/api/webforms")
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Failed to load webforms")
      setWebforms(body.webforms || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load webforms")
    } finally {
      setRefreshing(false)
    }
  }, [])

  const loadInitial = useCallback(async () => {
    setLoading(true)
    setEnvError(null)
    try {
      await Promise.all([loadPipelines(), loadWebforms()])
    } finally {
      setLoading(false)
    }
  }, [loadPipelines, loadWebforms])

  useEffect(() => {
    void loadInitial()
  }, [loadInitial])

  useEffect(() => {
    if (builder.id !== null || builder.pipelineId || pipelines.length === 0) {
      return
    }

    setBuilder((prev) => ({
      ...prev,
      pipelineId: pipelines[0]?.id || "",
      stageId: getDefaultStageIdForPipeline(pipelines, pipelines[0]?.id || ""),
    }))
  }, [builder.id, builder.pipelineId, pipelines])

  const fetchDetail = async (id: string) => {
    setLoadingDetailId(id)
    setError(null)
    setEnvError(null)
    try {
      const res = await fetch(`/api/webforms/${id}`)
      const body = await res.json().catch(() => ({}))
      if (res.status === 500 && body.error) {
        setEnvError(body.error)
        return null
      }
      if (!res.ok) throw new Error(body.error || "Failed to load webform")
      const detail = body.webform as WebformDetail
      const embedSnippet = body.embedSnippet as string | undefined
      const iframeSnippet = body.iframeSnippet as string | undefined
      setDetails((prev) => ({ ...prev, [id]: { ...detail, embedSnippet, iframeSnippet } }))
      return { detail, embedSnippet, iframeSnippet }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load webform")
      return null
    } finally {
      setLoadingDetailId(null)
    }
  }

  const resetBuilder = () => {
    setBuilder(getDefaultBuilderState(pipelines))
  }

  const handlePipelineChange = (pipelineId: string) => {
    setBuilder((prev) => ({
      ...prev,
      pipelineId,
      stageId: getDefaultStageIdForPipeline(pipelines, pipelineId),
    }))
  }

  const handleAddField = () => {
    setBuilder((prev) => ({
      ...prev,
      fields: [...prev.fields, { key: `field_${prev.fields.length + 1}`, label: "Yangi maydon", type: "text", required: false }],
    }))
  }

  const handleFieldChange = (idx: number, key: keyof WebformField, value: string | boolean) => {
    setBuilder((prev) => ({
      ...prev,
      fields: prev.fields.map((f, i) => (i === idx ? { ...f, [key]: value } : f)),
    }))
  }

  const handleRemoveField = (idx: number) => {
    setBuilder((prev) => ({ ...prev, fields: prev.fields.filter((_, i) => i !== idx) }))
  }

  const handleEdit = async (id: string) => {
    const cached = details[id]
    let detail = cached
    if (!detail) {
      const fetched = await fetchDetail(id)
      detail = fetched?.detail as WebformDetail
    }
    if (!detail) return
    setBuilder({
      id: detail.id,
      name: detail.name,
      pipelineId: detail.pipeline?.id || detail.pipelineId || "",
      stageId: detail.stage?.id || detail.stageId || "",
      enabled: detail.enabled,
      fields: detail.fieldsJson || DEFAULT_FIELDS,
    })
    setSelectedId(id)
  }

  const handleSave = async () => {
    if (!builder.name.trim()) {
      setError("Nom kiritilishi shart")
      return
    }
    if (!builder.pipelineId || !builder.stageId) {
      setError("Voronka va bosqich kiritilishi shart")
      return
    }
    if (!stageOptions.some((stage) => stage.id === builder.stageId)) {
      setError("Tanlangan bosqich endi mavjud emas. Qaytadan tanlang.")
      return
    }
    if (!builder.fields.length) {
      setError("Kamida bitta maydon qo'shing")
      return
    }
    if (builder.fields.some((f) => !f.key.trim() || !f.label.trim())) {
      setError("Maydon kaliti va nomi kiritilishi shart")
      return
    }

    setSaving(true)
    setError(null)
    try {
      const payload = {
        name: builder.name.trim(),
        pipelineId: builder.pipelineId,
        stageId: builder.stageId,
        enabled: builder.enabled,
        fieldsJson: builder.fields.map((f) => ({ ...f, key: f.key.trim(), label: f.label.trim() })),
      }
      const method = builder.id ? "PUT" : "POST"
      const url = builder.id ? `/api/webforms/${builder.id}` : "/api/webforms"
      await api.request(url, {
        method,
        body: JSON.stringify(payload),
      })
      resetBuilder()
      await loadWebforms()
      if (builder.id) await fetchDetail(builder.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save webform")
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    const confirmed = await confirmAsync({
      title: "Veb-formani o'chirish",
      message: "Ushbu veb-formani o'chirishni xohlaysizmi?",
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return

    setDeletingId(id)
    setError(null)
    try {
      await api.request(`/api/webforms/${id}`, { method: "DELETE" })
      await loadWebforms()
      setDetails((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      if (selectedId === id) setSelectedId(null)
      if (builder.id === id) resetBuilder()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete webform")
    } finally {
      setDeletingId(null)
    }
  }

  const handleSelectPreview = async (id: string) => {
    setSelectedId(id)
    if (!details[id]) {
      await fetchDetail(id)
    }
  }

  const selectedDetail = selectedId ? details[selectedId] : null

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Veb-formalar</CardTitle>
          <CardDescription>Lidlarni to'plang, voronka va bosqichni tanlang va formani saytga joylashtiring.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {refreshing && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <Button variant="outline" size="sm" onClick={() => void loadWebforms()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Yangilash
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {envError && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            {envError} — embeds yaratilishi uchun env faylida APP_URL ni sozlang.
          </div>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Veb-formalar yuklanmoqda...
            </div>
          ) : (
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
              <Card className="border-border/70 bg-muted/15 shadow-none">
                <CardHeader className="pb-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-foreground">{builder.id ? "Veb-formani tahrirlash" : "Yangi veb-forma"}</h3>
                {builder.id && (
                  <Button variant="ghost" size="sm" onClick={resetBuilder}>
                    Bekor qilish
                  </Button>
                )}
                </div>
                </CardHeader>
                <CardContent className="space-y-4">
                <div className="space-y-1">
                  <Label htmlFor="wf-name">Nomi</Label>
                  <Input
                    id="wf-name"
                    value={builder.name}
                    onChange={(e) => setBuilder((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="Veb-sayt muloqot formasi"
                  />
                </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label>Voronka</Label>
                        <Select value={builder.pipelineId} onValueChange={handlePipelineChange}>
                        <SelectTrigger className="bg-background border-border h-10">
                          <SelectValue placeholder="Tanlang" />
                        </SelectTrigger>
                        <SelectContent>
                          {pipelines.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>Bosqich</Label>
                      <Select value={builder.stageId} onValueChange={(v) => setBuilder((prev) => ({ ...prev, stageId: v }))} disabled={!builder.pipelineId}>
                        <SelectTrigger className="bg-background border-border h-10">
                          <SelectValue placeholder="Tanlang" />
                        </SelectTrigger>
                        <SelectContent>
                          {stageOptions.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pt-2">
                    <Checkbox
                      id="wf-enabled"
                      checked={builder.enabled}
                      onCheckedChange={(checked) => setBuilder((prev) => ({ ...prev, enabled: Boolean(checked) }))}
                    />
                    <Label htmlFor="wf-enabled" className="text-sm font-normal cursor-pointer">
                      Yoqilgan
                    </Label>
                  </div>

                  <Separator />

                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-semibold text-foreground">Maydonlar</h4>
                        <p className="text-xs text-muted-foreground">Veb-formada ko'rsatiladigan kirish maydonlarini qo'shing.</p>
                      </div>
                      <Button variant="outline" size="sm" onClick={handleAddField}>
                        <Plus className="mr-2 h-4 w-4" /> Maydon qo'shish
                      </Button>
                    </div>
                    <ScrollArea className="max-h-[420px] pr-4">
                      <div className="space-y-3">
                        {builder.fields.map((field, idx) => (
                          <div key={`${field.key}-${idx}`} className="rounded-md border border-border p-3">
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="space-y-1">
                                <Label>Nomi</Label>
                                <Input
                                  value={field.label}
                                  onChange={(e) => handleFieldChange(idx, "label", e.target.value)}
                                  placeholder="To'liq ism"
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Maydon kaliti</Label>
                                <Input
                                  value={field.key}
                                  onChange={(e) => handleFieldChange(idx, "key", e.target.value)}
                                  placeholder="name"
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Turi</Label>
                                <Select value={field.type} onValueChange={(v) => handleFieldChange(idx, "type", v)}>
                                  <SelectTrigger className="bg-background border-border h-10">
                                    <SelectValue placeholder="Tanlang" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {FIELD_TYPES.map((t) => (
                                      <SelectItem key={t.value} value={t.value}>
                                        {t.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                              <div className="flex items-center justify-between gap-2 pt-6">
                                <div className="flex items-center gap-2">
                                  <Checkbox
                                    id={`wf-req-${idx}`}
                                    checked={Boolean(field.required)}
                                    onCheckedChange={(checked) => handleFieldChange(idx, "required", checked)}
                                  />
                                  <Label htmlFor={`wf-req-${idx}`} className="text-sm font-normal cursor-pointer">
                                    Majburiy
                                  </Label>
                                </div>
                                <Button variant="ghost" size="sm" onClick={() => handleRemoveField(idx)}>
                                  <Trash className="h-4 w-4" />
                                </Button>
                              </div>
                            </div>
                          </div>
                        ))}
                        {builder.fields.length === 0 && (
                          <p className="text-xs text-muted-foreground">Hozircha maydonlar yo'q. Kamida bittasini qo'shing.</p>
                        )}
                      </div>
                    </ScrollArea>
                  </div>

                  <div className="flex items-center gap-3">
                    <Button onClick={() => void handleSave()} disabled={saving}>
                      {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                      {builder.id ? "Saqlash" : "Veb-formani yaratish"}
                    </Button>
                    <Button variant="outline" onClick={resetBuilder} disabled={saving}>
                      Tozalash
                    </Button>
                  </div>
                </CardContent>
              </Card>

            <div className="space-y-4">
              <Card className="border-border/70 bg-card/95 shadow-none">
                <CardHeader className="pb-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">Mavjud veb-formalar</h3>
                <span className="text-xs text-muted-foreground">jami {webforms.length} ta</span>
              </div>
                </CardHeader>
                <CardContent className="space-y-4">
              <div className="overflow-hidden rounded-md border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nomi</TableHead>
                      <TableHead>Voronka / Bosqich</TableHead>
                      <TableHead>Arizalar</TableHead>
                      <TableHead className="text-right">Amallar</TableHead>
                    </TableRow>
                  </TableHeader>
                    <TableBody>
                      {webforms.map((wf) => (
                        <TableRow key={wf.id} className={!wf.enabled ? "bg-muted/50" : undefined}>
                          <TableCell className="font-medium">
                            <div className="flex items-center gap-2">
                              <span>{wf.name}</span>
                              {!wf.enabled && <span className="text-xs text-muted-foreground">(o'chirilgan)</span>}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            <div>{wf.pipeline?.name || ""}</div>
                            <div className="text-xs text-muted-foreground">{wf.stage?.name || ""}</div>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">{wf._count?.submissions ?? 0}</TableCell>
                          <TableCell className="flex justify-end gap-2 text-sm">
                            <Button variant="ghost" size="sm" onClick={() => void handleSelectPreview(wf.id)}>
                              <Eye className="mr-1 h-4 w-4" /> Ko'rish
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => void handleEdit(wf.id)}>
                              Tahrirlash
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive/90"
                              onClick={() => void handleDelete(wf.id)}
                              disabled={deletingId === wf.id}
                            >
                              {deletingId === wf.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash className="mr-2 h-4 w-4" />}
                              O'chirish
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                      {webforms.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={4} className="text-center text-sm text-muted-foreground">
                            Hozircha veb-formalar yo'q.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                </Table>
              </div>
                </CardContent>
              </Card>

              {selectedDetail && (
                <Card className="border-border/70 bg-muted/10 shadow-none">
                  <CardHeader className="pb-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-foreground">Ko'rish: {selectedDetail.name}</p>
                      <p className="text-xs text-muted-foreground">Ommaviy forma maydonlari va joylashtirish kodi</p>
                    </div>
                    {loadingDetailId === selectedDetail.id && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                  </div>
                  </CardHeader>
                  <CardContent className="space-y-4">

                  <div className="space-y-2 rounded-md border border-border bg-muted p-3">
                    {selectedDetail.fieldsJson?.map((f) => (
                      <div key={f.key} className="space-y-1 text-sm">
                        <div className="font-medium text-foreground">{f.label}</div>
                        {f.type === "textarea" ? (
                          <Textarea
                            rows={2}
                            placeholder={f.label}
                            readOnly
                          />
                        ) : (
                          <Input placeholder={f.label} readOnly />
                        )}
                        {f.required && <span className="text-xs text-amber-600">Majburiy</span>}
                      </div>
                    ))}
                    {(!selectedDetail.fieldsJson || selectedDetail.fieldsJson.length === 0) && (
                      <p className="text-xs text-muted-foreground">Maydonlar sozlanmagan.</p>
                    )}
                  </div>

                    {selectedDetail.embedSnippet && (
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-semibold text-foreground">Script joylashtirish kodi</p>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                void navigator.clipboard.writeText(selectedDetail.embedSnippet || "")
                              }}
                            >
                              <Copy className="mr-2 h-4 w-4" /> Nusxa olish
                            </Button>
                          </div>
                          <Textarea
                            className="font-mono text-xs"
                            rows={6}
                            readOnly
                            value={selectedDetail.embedSnippet}
                          />
                        </div>

                        {selectedDetail.iframeSnippet && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <p className="text-sm font-semibold text-foreground">Iframe joylashtirish kodi</p>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  void navigator.clipboard.writeText(selectedDetail.iframeSnippet || "")
                                }}
                              >
                                <Copy className="mr-2 h-4 w-4" /> Nusxa olish
                              </Button>
                            </div>
                            <Textarea
                              className="font-mono text-xs"
                              rows={3}
                              readOnly
                              value={selectedDetail.iframeSnippet}
                            />
                          </div>
                        )}
                      </div>
                    )}

                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default WebformsSettings
