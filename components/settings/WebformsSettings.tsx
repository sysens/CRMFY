"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Copy, Loader2, RefreshCw, Eye } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SaveToggle } from "@/components/ui/save-toggle"
import { TimedUndoAction } from "@/components/ui/shimmer-button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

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
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [webforms, setWebforms] = useState<WebformListItem[]>([])
  const [details, setDetails] = useState<Record<string, WebformDetail & { webhookUrl?: string }>>({})


  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null)

  const [builder, setBuilder] = useState<BuilderState>(defaultBuilder())
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const stageOptions = useMemo(() => {
    const pipeline = pipelines.find((p) => p.id === builder.pipelineId)
    return pipeline?.stages ?? []
  }, [pipelines, builder.pipelineId])

  const loadPipelines = useCallback(async () => {
    try {
      const res = await fetch("/api/pipelines?purpose=leads")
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
    try {
      const res = await fetch(`/api/webforms/${id}`)
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Failed to load webform")
      const detail = body.webform as WebformDetail
      const webhookUrl = body.webhookUrl as string | undefined
      setDetails((prev) => ({ ...prev, [id]: { ...detail, webhookUrl } }))
      return { detail, webhookUrl }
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
    setSaving(true)
    setError(null)
    try {
      const payload = {
        name: builder.name.trim(),
        pipelineId: builder.pipelineId,
        stageId: builder.stageId,
        enabled: builder.enabled,
        fieldsJson: builder.fields.length > 0 ? builder.fields : DEFAULT_FIELDS,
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
    <Card className="border-neutral-200/70 bg-neutral-50/82 shadow-sm backdrop-blur-xl dark:border-neutral-800/70 dark:bg-neutral-900/62">
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Veb-formalar</CardTitle>
          <CardDescription className="text-neutral-500 dark:text-neutral-400">
            Tashqi React yoki HTML formalardan keladigan webhook so'rovlarini kerakli voronka bosqichiga ulang.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {refreshing && <Loader2 className="h-4 w-4 animate-spin text-neutral-500" />}
          <Button variant="outline" size="sm" onClick={() => void loadWebforms()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Yangilash
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p className="text-sm text-red-600">{error}</p>}
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Veb-formalar yuklanmoqda...
            </div>
          ) : (
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
              <Card className="border-border/70 bg-neutral-200/15 dark:bg-neutral-800/15 shadow-none">
                <CardHeader className="pb-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">{builder.id ? "Veb-formani tahrirlash" : "Yangi veb-forma"}</h3>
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
                        <SelectTrigger className="bg-neutral-50 dark:bg-neutral-950 border-border h-10">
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
                        <SelectTrigger className="bg-neutral-50 dark:bg-neutral-950 border-border h-10">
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

                  <div className="rounded-2xl border border-neutral-200/70 bg-neutral-50/70 p-4 text-sm text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-300">
                    <h4 className="font-semibold text-neutral-950 dark:text-neutral-50">Webhook URL orqali qabul qilish</h4>
                    <p className="mt-1 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                      Kompaniya o'z saytida istalgan React yoki HTML formani yaratadi va submit paytida shu webform IDga bog'langan URLga JSON yoki form-data yuboradi.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <SaveToggle
                      disabled={saving}
                      idleText={builder.id ? "Saqlash" : "Yaratish"}
                      loading={saving}
                      onClick={handleSave}
                      savedText="Saqlandi"
                    />
                    <Button variant="outline" onClick={resetBuilder} disabled={saving}>
                      Tozalash
                    </Button>
                  </div>
                </CardContent>
              </Card>

            <div className="space-y-4">
              <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none">
                <CardHeader className="pb-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Mavjud veb-formalar</h3>
                <span className="text-xs text-neutral-500 dark:text-neutral-400">jami {webforms.length} ta</span>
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
                        <TableRow key={wf.id} className={!wf.enabled ? "bg-neutral-200/50 dark:bg-neutral-800/50" : undefined}>
                          <TableCell className="font-medium">
                            <div className="flex items-center gap-2">
                              <span>{wf.name}</span>
                              {!wf.enabled && <span className="text-xs text-neutral-500 dark:text-neutral-400">(o'chirilgan)</span>}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm text-neutral-500 dark:text-neutral-400">
                            <div>{wf.pipeline?.name || ""}</div>
                            <div className="text-xs text-neutral-500 dark:text-neutral-400">{wf.stage?.name || ""}</div>
                          </TableCell>
                          <TableCell className="text-sm text-neutral-500 dark:text-neutral-400">{wf._count?.submissions ?? 0}</TableCell>
                          <TableCell className="flex justify-end gap-2 text-sm">
                            <Button variant="ghost" size="sm" onClick={() => void handleSelectPreview(wf.id)}>
                              <Eye className="mr-1 h-4 w-4" /> Ko'rish
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => void handleEdit(wf.id)}>
                              Tahrirlash
                            </Button>
                            <TimedUndoAction
                              className="h-9"
                              deleteLabel="O'chirish"
                              disabled={deletingId === wf.id}
                              initialSeconds={6}
                              onConfirm={() => handleDelete(wf.id)}
                              onImmediateDelete={() => handleDelete(wf.id)}
                              undoLabel="Bekor"
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                      {webforms.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={4} className="text-center text-sm text-neutral-500 dark:text-neutral-400">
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
                <Card className="border-border/70 bg-neutral-200/10 dark:bg-neutral-800/10 shadow-none">
                  <CardHeader className="pb-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Ko'rish: {selectedDetail.name}</p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">Tashqi formalar uchun webhook URL</p>
                    </div>
                    {loadingDetailId === selectedDetail.id && <Loader2 className="h-4 w-4 animate-spin text-neutral-500 dark:text-neutral-400" />}
                  </div>
                  </CardHeader>
                  <CardContent className="space-y-4">

                    <div className="space-y-3 rounded-2xl border border-neutral-200/70 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-neutral-900/70">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Webhook URL</p>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            void navigator.clipboard.writeText(selectedDetail.webhookUrl || "")
                          }}
                        >
                          <Copy className="mr-2 h-4 w-4" /> Nusxa olish
                        </Button>
                      </div>
                      <div className="rounded-xl border border-neutral-200 bg-neutral-100 px-3 py-2 font-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">
                        {selectedDetail.webhookUrl || "Webhook URL yuklanmadi"}
                      </div>
                      <pre className="overflow-x-auto rounded-xl border border-neutral-200 bg-neutral-100 p-3 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">{`await fetch("${selectedDetail.webhookUrl || "WEBHOOK_URL"}", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    name: "Ali Valiyev",
    phone: "+998901234567",
    email: "ali@example.com",
    message: "Men bilan bog'laning"
  })
})`}</pre>

                      <div className="mt-3 space-y-2">
                        <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">HTML forma (Tilda, Wix va boshqalar uchun)</p>
                        <pre className="overflow-x-auto rounded-xl border border-neutral-200 bg-neutral-100 p-3 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">{`<form action="${selectedDetail.webhookUrl || "WEBHOOK_URL"}" method="POST">
  <input name="name" placeholder="Ism" required />
  <input name="phone" placeholder="Telefon" required />
  <input name="email" placeholder="Email" />
  <!-- Istalgan qo'shimcha fieldlar: -->
  <input name="shahar" placeholder="Shahar" />
  <input name="maktab" placeholder="Maktab" />
  <!-- Muvaffaqiyatdan keyin qayerga yo'naltirish: -->
  <input type="hidden" name="_redirect" value="https://sizningsayt.uz/rahmat" />
  <button type="submit">Yuborish</button>
</form>`}</pre>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          <span className="font-semibold text-neutral-700 dark:text-neutral-300">_redirect</span> — forma yuborilgandan keyin foydalanuvchi shu sahifaga o'tkaziladi. Agar yo'q bo'lsa JSON javob qaytariladi.
                        </p>
                      </div>
                    </div>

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
