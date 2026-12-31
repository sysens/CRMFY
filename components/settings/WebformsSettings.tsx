"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { AlertTriangle, Copy, Eye, EyeOff, KeyRound, Loader2, Pencil, RefreshCw, ShieldCheck } from "lucide-react"
import { toast } from "sonner"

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
import { WebformFieldsEditor, type WebformField } from "@/components/settings/WebformFieldsEditor"
import { api } from "@/lib/client/api"
import { fetchWithNetworkError } from "@/lib/client/error-handling"
import { useUnsavedChanges } from "./unsaved-changes"

const SECRET_MASK = "•".repeat(24)

interface PipelineStage {
  id: string
  name: string
  stageType?: string
}

interface Pipeline {
  id: string
  name: string
  stages: PipelineStage[]
}

interface WebformListItem {
  id: string
  name: string
  enabled: boolean
  pipelineId?: string
  stageId?: string
  pipeline?: { id: string; name: string; deletedAt?: string | null }
  stage?: { id: string; name: string; deletedAt?: string | null }
  _count?: { submissions: number }
  webhookEnabled?: boolean
  hasWebhookSecret?: boolean
  successRedirectUrl?: string | null
}

interface WebformDetail extends WebformListItem {
  fieldsJson: WebformField[]
  webhookUrl?: string
  /** false — serverda Turnstile kalitlari yo'q, ochiq forma sahifasi 503 qaytaradi */
  publicFormAvailable?: boolean
}

interface BuilderState {
  id: string | null
  name: string
  pipelineId: string
  stageId: string
  enabled: boolean
  webhookEnabled: boolean
  successRedirectUrl: string
  fields: WebformField[]
}

interface WebformMutationResponse {
  webform?: { id: string }
  webhookSecret?: string
}

interface WebhookSecretResponse {
  webhookSecret?: string | null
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
  webhookEnabled: false,
  successRedirectUrl: "",
  fields: [...DEFAULT_FIELDS],
})

// Yakuniy bosqichga tushgan yangi lid doskada ko'rinmaydi. Standart ustunlarning turi faqat ID'sida yozilgan.
function isOpenStage(stage: PipelineStage): boolean {
  return stage.stageType !== "won" && stage.stageType !== "lost" && !/:(CONVERTED|JUNK)$/.test(stage.id)
}

function getDefaultStageIdForPipeline(pipelines: Pipeline[], pipelineId: string): string {
  return pipelines.find((pipeline) => pipeline.id === pipelineId)?.stages[0]?.id || ""
}

function getDefaultBuilderState(pipelines: Pipeline[]): BuilderState {
  const firstPipelineId = pipelines[0]?.id || ""
  return {
    ...defaultBuilder(),
    pipelineId: firstPipelineId,
    stageId: getDefaultStageIdForPipeline(pipelines, firstPipelineId),
  }
}

function toBuilderState(detail: WebformDetail): BuilderState {
  return {
    id: detail.id,
    name: detail.name,
    pipelineId: detail.pipeline?.id || detail.pipelineId || "",
    stageId: detail.stage?.id || detail.stageId || "",
    enabled: detail.enabled,
    webhookEnabled: Boolean(detail.webhookEnabled),
    successRedirectUrl: detail.successRedirectUrl || "",
    fields: detail.fieldsJson || DEFAULT_FIELDS,
  }
}

function getPublicFormUrl(webhookUrl: string | undefined): string | null {
  if (!webhookUrl) return null
  const publicUrl = webhookUrl.replace(/\/api\/public\/webforms\/([^/]+)\/webhook$/, "/webforms/$1")
  return publicUrl === webhookUrl ? null : publicUrl
}

const WebformsSettings = () => {
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [pipelinesLoaded, setPipelinesLoaded] = useState(false)
  const [webforms, setWebforms] = useState<WebformListItem[]>([])
  const [details, setDetails] = useState<Record<string, WebformDetail>>({})
  const [canEdit, setCanEdit] = useState(false)

  const [loading, setLoading] = useState(true)
  // Boshidan true: sahifa ochilishi bilan birinchi yuklash ketadi
  const [refreshing, setRefreshing] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null)

  // Ochiq secret'lar faqat xotirada (sahifa yangilansa yo'qoladi); hech qayerga saqlanmaydi
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, string>>({})
  const [visibleSecretId, setVisibleSecretId] = useState<string | null>(null)
  const [secretBusyId, setSecretBusyId] = useState<string | null>(null)

  const [builder, setBuilder] = useState<BuilderState>(defaultBuilder())
  const [error, setError] = useState<string | null>(null)
  // Karta uzun: umumiy xato tepada, saqlash xatosi esa tugma yonida ko'rinadi
  const [saveError, setSaveError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const editedDetail = builder.id ? details[builder.id] : undefined
  useUnsavedChanges(
    JSON.stringify(builder) !== JSON.stringify(editedDetail ? toBuilderState(editedDetail) : getDefaultBuilderState(pipelines))
  )

  const stageOptions = useMemo(() => {
    const pipeline = pipelines.find((p) => p.id === builder.pipelineId)
    return pipeline?.stages ?? []
  }, [pipelines, builder.pipelineId])

  const loadPipelines = useCallback(() =>
    fetchWithNetworkError("/api/pipelines?purpose=leads").then(async (res) => {
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Voronkalarni yuklab bo'lmadi")
      const loaded: Pipeline[] = body.pipelines || []
      setPipelines(loaded.map((pipeline) => ({ ...pipeline, stages: pipeline.stages.filter(isOpenStage) })))
      setPipelinesLoaded(true)
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Voronkalarni yuklab bo'lmadi")
    }), [])

  const fetchWebforms = useCallback(() =>
    fetchWithNetworkError("/api/webforms").then(async (res) => {
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Veb-formalarni yuklab bo'lmadi")
      setWebforms(body.webforms || [])
      setCanEdit(Boolean(body.permissions?.canEdit))
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Veb-formalarni yuklab bo'lmadi")
    }).finally(() => {
      setRefreshing(false)
    }), [])

  const loadWebforms = () => {
    setRefreshing(true)
    setError(null)
    return fetchWebforms()
  }

  useEffect(() => {
    void Promise.all([loadPipelines(), fetchWebforms()]).finally(() => setLoading(false))
  }, [loadPipelines, fetchWebforms])

  const defaultPipelineId = pipelines[0]?.id
  if (builder.id === null && !builder.pipelineId && defaultPipelineId) {
    setBuilder((prev) => ({
      ...prev,
      pipelineId: defaultPipelineId,
      stageId: getDefaultStageIdForPipeline(pipelines, defaultPipelineId),
    }))
  }

  const fetchDetail = async (id: string) => {
    setLoadingDetailId(id)
    setError(null)
    try {
      const res = await fetchWithNetworkError(`/api/webforms/${id}`)
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Veb-formani yuklab bo'lmadi")
      const detail: WebformDetail = {
        ...body.webform,
        webhookUrl: body.webhookUrl,
        publicFormAvailable: body.publicFormAvailable,
      }
      setDetails((prev) => ({ ...prev, [id]: detail }))
      return detail
    } catch (err) {
      setError(err instanceof Error ? err.message : "Veb-formani yuklab bo'lmadi")
      return null
    } finally {
      setLoadingDetailId(null)
    }
  }

  const rememberSecret = (id: string, secret: string) => {
    setRevealedSecrets((prev) => ({ ...prev, [id]: secret }))
  }

  const resetBuilder = () => {
    setSaveError(null)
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
    if (!canEdit) return
    // Keshdan olinmaydi: eskirgan nusxani saqlash boshqa admin o'zgarishini bekor qilardi
    const detail = await fetchDetail(id)
    if (!detail) return
    setBuilder(toBuilderState(detail))
    setSelectedId(id)
  }

  const handleSave = async () => {
    if (!canEdit) return
    setSaving(true)
    setError(null)
    setSaveError(null)
    try {
      if (!builder.name.trim()) {
        throw new Error("Nom kiritilishi shart")
      }
      if (!builder.pipelineId || !builder.stageId) {
        throw new Error("Voronka va bosqich kiritilishi shart")
      }
      if (!pipelines.some((pipeline) => pipeline.id === builder.pipelineId)) {
        throw new Error("Bu forma lidlar voronkasiga ulanmagan yoki voronka o'chirilgan. Lidlar voronkasini tanlang.")
      }
      if (!stageOptions.some((stage) => stage.id === builder.stageId)) {
        throw new Error("Tanlangan bosqich o'chirilgan yoki yakuniy. Ochiq bosqichni tanlang.")
      }
      const fields = builder.fields.map((field) => ({ ...field, key: field.key.trim(), label: field.label.trim() }))
      if (fields.length === 0) {
        throw new Error("Kamida bitta maydon qo'shing")
      }
      if (fields.some((field) => !field.key || !field.label)) {
        throw new Error("Har bir maydonning nomi va kaliti kiritilishi shart")
      }
      if (new Set(fields.map((field) => field.key)).size !== fields.length) {
        throw new Error("Maydon kalitlari takrorlanmasligi kerak")
      }
      const successRedirectUrl = builder.successRedirectUrl.trim()
      if (successRedirectUrl && !/^https?:\/\//i.test(successRedirectUrl)) {
        throw new Error("Muvaffaqiyat sahifasi to'liq URL bo'lishi kerak (https://...)")
      }
      const payload = {
        name: builder.name.trim(),
        pipelineId: builder.pipelineId,
        stageId: builder.stageId,
        enabled: builder.enabled,
        webhookEnabled: builder.webhookEnabled,
        successRedirectUrl: successRedirectUrl || null,
        fieldsJson: fields,
      }
      const method = builder.id ? "PUT" : "POST"
      const url = builder.id ? `/api/webforms/${builder.id}` : "/api/webforms"
      const response = await api.request<WebformMutationResponse>(url, {
        method,
        body: JSON.stringify(payload),
      })
      const savedId = response?.webform?.id ?? builder.id
      if (savedId && response?.webhookSecret) {
        rememberSecret(savedId, response.webhookSecret)
      }
      resetBuilder()
      await loadWebforms()
      if (builder.id) await fetchDetail(builder.id)
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Veb-formani saqlab bo'lmadi")
      // SaveToggle xatoni shu orqali biladi, aks holda "Saqlandi" deb ko'rsatadi
      throw err
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!canEdit) return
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
      setRevealedSecrets((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      if (selectedId === id) setSelectedId(null)
      if (builder.id === id) resetBuilder()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Veb-formani o'chirib bo'lmadi")
    } finally {
      setDeletingId(null)
    }
  }

  const handleSelectPreview = async (id: string) => {
    setSelectedId(id)
    setVisibleSecretId(null)
    await fetchDetail(id)
  }

  const handleRefresh = async () => {
    await Promise.all([loadPipelines(), loadWebforms()])
    if (selectedId) await fetchDetail(selectedId)
  }

  const loadSecret = async (id: string): Promise<string | null> => {
    const cached = revealedSecrets[id]
    if (cached) return cached
    const response = await api.request<WebhookSecretResponse>(`/api/webforms/${id}/webhook-secret`)
    const secret = response?.webhookSecret ?? null
    if (secret) rememberSecret(id, secret)
    return secret
  }

  const handleToggleSecretVisibility = async (id: string) => {
    if (!canEdit) return
    if (visibleSecretId === id) {
      setVisibleSecretId(null)
      return
    }
    setSecretBusyId(id)
    setError(null)
    try {
      const secret = await loadSecret(id)
      if (secret) setVisibleSecretId(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kalitni yuklab bo'lmadi")
    } finally {
      setSecretBusyId(null)
    }
  }

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success("Nusxalandi")
    } catch {
      toast.error("Nusxalab bo'lmadi")
    }
  }

  const handleCopySecret = async (id: string) => {
    if (!canEdit) return
    setSecretBusyId(id)
    setError(null)
    try {
      const secret = await loadSecret(id)
      if (secret) await copyText(secret)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kalitni yuklab bo'lmadi")
    } finally {
      setSecretBusyId(null)
    }
  }

  const handleRegenerateSecret = async (id: string, hadSecret: boolean) => {
    if (!canEdit) return
    if (
      hadSecret &&
      !window.confirm("Eski kalit darhol bekor bo'ladi va uni ishlatayotgan integratsiyalar to'xtaydi. Davom etasizmi?")
    ) {
      return
    }
    setSecretBusyId(id)
    setError(null)
    try {
      const response = await api.request<WebhookSecretResponse>(`/api/webforms/${id}/webhook-secret`, {
        method: "POST",
      })
      if (response?.webhookSecret) {
        rememberSecret(id, response.webhookSecret)
        setVisibleSecretId(id)
      }
      setDetails((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id], hasWebhookSecret: true } } : prev))
      await loadWebforms()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kalitni yangilab bo'lmadi")
    } finally {
      setSecretBusyId(null)
    }
  }

  const selectedDetail = selectedId ? details[selectedId] : null
  const selectedWebhookUrl = selectedDetail?.webhookUrl || "WEBHOOK_URL"
  const selectedPublicFormUrl = getPublicFormUrl(selectedDetail?.webhookUrl)
  const selectedSecret = selectedDetail ? revealedSecrets[selectedDetail.id] : undefined
  const selectedSecretVisible = Boolean(selectedDetail && visibleSecretId === selectedDetail.id && selectedSecret)
  const selectedHasSecret = Boolean(selectedDetail?.hasWebhookSecret || selectedSecret)
  const selectedLegacyMode = Boolean(selectedDetail?.webhookEnabled && !selectedHasSecret)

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
          <Button variant="outline" size="sm" onClick={() => void handleRefresh()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Yangilash
          </Button>
        </div>
      </CardHeader>
      <CardContent className="@container space-y-4">
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Veb-formalar yuklanmoqda...
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 @min-[1040px]:grid-cols-[minmax(400px,1fr)_minmax(0,auto)]">
              {canEdit ? (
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
                      <Label htmlFor="wf-pipeline">Voronka</Label>
                        <Select value={builder.pipelineId} onValueChange={handlePipelineChange}>
                        <SelectTrigger id="wf-pipeline" className="bg-neutral-50 dark:bg-neutral-950 border-border h-10">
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
                      <Label htmlFor="wf-stage">Bosqich</Label>
                      <Select value={builder.stageId} onValueChange={(v) => setBuilder((prev) => ({ ...prev, stageId: v }))} disabled={!builder.pipelineId}>
                        <SelectTrigger id="wf-stage" className="bg-neutral-50 dark:bg-neutral-950 border-border h-10">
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
                  {pipelinesLoaded && pipelines.length === 0 && (
                    <p className="text-xs leading-relaxed text-amber-700 dark:text-amber-300">
                      Forma lidlar voronkasiga ulanadi, lekin bunday voronka hali yo'q. Sozlamalar → Voronkalar bo'limida turi &quot;Lidlar&quot; bo'lgan voronka yarating.
                    </p>
                  )}
                  <WebformFieldsEditor
                    fields={builder.fields}
                    onChange={(fields) => setBuilder((prev) => ({ ...prev, fields }))}
                  />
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

                  <div className="space-y-4 rounded-2xl border border-neutral-200/70 bg-neutral-50/70 p-4 text-sm text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-300">
                    <div className="flex items-start gap-2">
                      <Checkbox
                        id="wf-webhook-enabled"
                        className="mt-0.5"
                        checked={builder.webhookEnabled}
                        onCheckedChange={(checked) => setBuilder((prev) => ({ ...prev, webhookEnabled: Boolean(checked) }))}
                      />
                      <div>
                        <Label htmlFor="wf-webhook-enabled" className="cursor-pointer font-semibold text-neutral-950 dark:text-neutral-50">
                          Webhook URL orqali qabul qilish
                        </Label>
                        <p className="mt-1 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                          Kompaniya o'z saytida istalgan React yoki HTML formani yaratadi va submit paytida shu webform IDga bog'langan URLga JSON yoki form-data yuboradi.
                          Yoqilganda maxfiy kalit avtomatik yaratiladi va har bir so'rov shu kalit bilan imzolanishi shart. O'chiq bo'lsa webhook manzili so'rovlarni qabul qilmaydi.
                        </p>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="wf-success-url">Muvaffaqiyat sahifasi (ixtiyoriy)</Label>
                      <Input
                        id="wf-success-url"
                        type="url"
                        inputMode="url"
                        value={builder.successRedirectUrl}
                        onChange={(e) => setBuilder((prev) => ({ ...prev, successRedirectUrl: e.target.value }))}
                        placeholder="https://sizningsayt.uz/rahmat"
                      />
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        Tayyor ochiq forma yuborilgach mijoz shu sahifaga o'tkaziladi. Webhook formasidagi{" "}
                        <span className="font-semibold">_redirect</span> faqat shu manzil bilan bir xil domenga (origin) yo'naltiradi; boshqa manzillar e'tiborsiz qoldiriladi.
                      </p>
                    </div>
                  </div>

                  {saveError && <p role="alert" className="text-sm text-red-600">{saveError}</p>}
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
              ) : (
              <Card className="border-border/70 bg-neutral-200/15 dark:bg-neutral-800/15 shadow-none">
                <CardContent className="space-y-2 pt-6 text-sm text-neutral-600 dark:text-neutral-300">
                  <p className="font-semibold text-neutral-950 dark:text-neutral-50">Ko'rish rejimi</p>
                  <p className="text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                    Veb-formalarni ko'rishingiz mumkin. Yaratish, tahrirlash, o'chirish va webhook kalitlarini boshqarish uchun &quot;Sozlamalarni tahrirlash&quot; huquqi kerak.
                  </p>
                </CardContent>
              </Card>
              )}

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
                              <span className="wrap-anywhere max-w-48 min-w-24 whitespace-normal">{wf.name}</span>
                              {!wf.enabled && <span className="text-xs text-neutral-500 dark:text-neutral-400">(o'chirilgan)</span>}
                              {wf.webhookEnabled && !wf.hasWebhookSecret && (
                                <span title="Webhook kalitsiz (legacy) rejimda ishlayapti">
                                  <AlertTriangle className="h-4 w-4 text-amber-500" aria-label="Webhook kalitsiz rejimda" />
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-normal text-sm text-neutral-500 dark:text-neutral-400">
                            <div className="wrap-anywhere max-w-48 min-w-24">{wf.pipeline?.name || ""}</div>
                            <div className="text-xs text-neutral-500 dark:text-neutral-400">{wf.stage?.name || ""}</div>
                            {(wf.pipeline?.deletedAt || wf.stage?.deletedAt) && (
                              <div className="text-xs text-amber-700 dark:text-amber-300">
                                {wf.pipeline?.deletedAt ? "Voronka" : "Bosqich"} o'chirilgan, qayta tanlang
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-neutral-500 dark:text-neutral-400">{wf._count?.submissions ?? 0}</TableCell>
                          <TableCell className="flex justify-end gap-2 text-sm">
                            <Button variant="ghost" size="sm" aria-label="Ko'rish" title="Ko'rish" onClick={() => void handleSelectPreview(wf.id)}>
                              <Eye className="h-4 w-4" />
                            </Button>
                            {canEdit && (
                              <>
                                <Button variant="ghost" size="sm" aria-label="Tahrirlash" title="Tahrirlash" onClick={() => void handleEdit(wf.id)}>
                                  <Pencil className="h-4 w-4" />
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
                              </>
                            )}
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
                      <p className="wrap-anywhere text-sm font-semibold text-neutral-950 dark:text-neutral-50">Ko'rish: {selectedDetail.name}</p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">Tashqi formalar uchun webhook URL</p>
                    </div>
                    {loadingDetailId === selectedDetail.id && <Loader2 className="h-4 w-4 animate-spin text-neutral-500 dark:text-neutral-400" />}
                  </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {selectedDetail.publicFormAvailable === false && (
                      <div className="flex gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <p>
                          Tayyor ochiq forma sahifasi hozir ishlamaydi: serverda Cloudflare Turnstile kalitlari (NEXT_PUBLIC_TURNSTILE_SITE_KEY,
                          TURNSTILE_SECRET_KEY) sozlanmagan. Webhook orqali qabul qilishga bu ta'sir qilmaydi.
                        </p>
                      </div>
                    )}

                    {!selectedDetail.webhookEnabled ? (
                      <div className="rounded-xl border border-neutral-200 bg-neutral-100 px-3 py-2 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">
                        Webhook o'chiq — bu manzil so'rovlarni qabul qilmaydi (404). Yoqish uchun formani tahrirlang.
                      </div>
                    ) : selectedLegacyMode ? (
                      <div className="flex gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="space-y-1">
                          <p className="font-semibold">Diqqat: webhook maxfiy kalitsiz (legacy) rejimda ishlayapti.</p>
                          <p>
                            Istalgan kishi bu manzilga soxta lid yuborishi mumkin. Darhol kalit yarating va integratsiyani imzo bilan yuborishga o'tkazing —
                            kalit yaratilgach imzosiz so'rovlar rad etiladi (401).
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                        <ShieldCheck className="h-4 w-4 shrink-0" />
                        Webhook yoqilgan — har bir so'rov maxfiy kalit bilan imzolanishi shart.
                      </div>
                    )}

                    {selectedDetail.webhookEnabled && (
                      <div className="space-y-2 rounded-2xl border border-neutral-200/70 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-neutral-900/70">
                        <div className="flex items-center justify-between gap-3">
                          <p className="flex items-center gap-2 text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                            <KeyRound className="h-4 w-4" /> Webhook maxfiy kaliti
                          </p>
                          {secretBusyId === selectedDetail.id && <Loader2 className="h-4 w-4 animate-spin text-neutral-500" />}
                        </div>
                        {canEdit ? (
                          <>
                            {selectedHasSecret && (
                              <div className="flex flex-wrap items-center gap-2">
                                <div className="min-w-0 flex-1 truncate rounded-xl border border-neutral-200 bg-neutral-100 px-3 py-2 font-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">
                                  {selectedSecretVisible ? selectedSecret : SECRET_MASK}
                                </div>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={secretBusyId === selectedDetail.id}
                                  onClick={() => void handleToggleSecretVisibility(selectedDetail.id)}
                                >
                                  {selectedSecretVisible ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                                  {selectedSecretVisible ? "Yashirish" : "Ko'rsatish"}
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={secretBusyId === selectedDetail.id}
                                  onClick={() => void handleCopySecret(selectedDetail.id)}
                                >
                                  <Copy className="mr-2 h-4 w-4" /> Nusxa olish
                                </Button>
                              </div>
                            )}
                            <Button
                              variant={selectedHasSecret ? "outline" : "default"}
                              size="sm"
                              disabled={secretBusyId === selectedDetail.id}
                              onClick={() => void handleRegenerateSecret(selectedDetail.id, selectedHasSecret)}
                            >
                              <RefreshCw className="mr-2 h-4 w-4" />
                              {selectedHasSecret ? "Kalitni yangilash" : "Kalit yaratish"}
                            </Button>
                            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                              Kalitni faqat o'z serveringizda saqlang — uni brauzer kodiga yoki HTML formaga qo'ymang.
                            </p>
                          </>
                        ) : (
                          <p className="text-xs text-neutral-500 dark:text-neutral-400">
                            {selectedHasSecret
                              ? "Kalit o'rnatilgan. Uni ko'rish yoki yangilash uchun \"Sozlamalarni tahrirlash\" huquqi kerak."
                              : "Kalit hali yaratilmagan. Yaratish uchun \"Sozlamalarni tahrirlash\" huquqi kerak."}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="space-y-3 rounded-2xl border border-neutral-200/70 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-neutral-900/70">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Webhook URL</p>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void copyText(selectedDetail.webhookUrl || "")}
                        >
                          <Copy className="mr-2 h-4 w-4" /> Nusxa olish
                        </Button>
                      </div>
                      <div className="break-all rounded-xl border border-neutral-200 bg-neutral-100 px-3 py-2 font-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">
                        {selectedDetail.webhookUrl || "Webhook URL yuklanmadi"}
                      </div>
                      <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">Server tomonidan imzolab yuborish (Node.js)</p>
                      <pre className="overflow-x-auto rounded-xl border border-neutral-200 bg-neutral-100 p-3 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">{`import crypto from "node:crypto"

// Kalit faqat serverda saqlanadi (masalan .env)
const secret = process.env.CRMFY_WEBHOOK_SECRET
const body = JSON.stringify({
  name: "Ali Valiyev",
  phone: "+998901234567",
  email: "ali@example.com",
  message: "Men bilan bog'laning"
})

// Imzo yuboriladigan RAW body baytlari ustida hisoblanadi
const signature = "sha256=" +
  crypto.createHmac("sha256", secret).update(body).digest("hex")

await fetch("${selectedWebhookUrl}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-CRMFY-Signature": signature,
    // Takroriy yetkazishda bir xil ID yuboring — lid ikki marta yaratilmaydi
    "X-CRMFY-Webhook-Id": "order-12345"
  },
  body
})`}</pre>
                      <ul className="list-disc space-y-1 pl-4 text-[11px] text-neutral-500 dark:text-neutral-400">
                        <li>
                          <span className="font-semibold text-neutral-700 dark:text-neutral-300">X-CRMFY-Signature</span> — <code>sha256=</code> + HMAC-SHA256(kalit, raw body) hex ko'rinishida.
                          Imzo o'rniga <code>Authorization: Bearer &lt;kalit&gt;</code> ham qabul qilinadi.
                        </li>
                        <li>
                          <span className="font-semibold text-neutral-700 dark:text-neutral-300">X-CRMFY-Webhook-Id</span> (ixtiyoriy) — idempotentlik kaliti: 24 soat ichida bir xil ID bilan qayta yuborilgan so'rov
                          yangi lid yaratmaydi va <code>{`{"success":true,"duplicate":true}`}</code> qaytaradi.
                        </li>
                        <li>Imzo noto'g'ri yoki yo'q bo'lsa 401, webhook o'chiq bo'lsa 404 qaytadi.</li>
                        <li>
                          Bitta serverdan (IP) 10 daqiqada 600 tagacha so'rov qabul qilinadi, kalitsiz rejimda — 30 ta. Limit oshsa 429 qaytadi: lid yo'qolmasligi uchun
                          so'rovni <code>Retry-After</code> sarlavhasidagi soniyadan keyin shu <code>X-CRMFY-Webhook-Id</code> bilan qayta yuboring.
                        </li>
                      </ul>

                      <div className="mt-3 space-y-2">
                        <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">HTML forma (Tilda, Wix va boshqalar uchun)</p>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          Brauzerdagi HTML forma maxfiy kalitni xavfsiz saqlay olmaydi va so'rovni imzolay olmaydi. Shuning uchun quyidagi to'g'ridan-to'g'ri forma faqat
                          kalitsiz (legacy) rejimda ishlaydi.
                          {selectedPublicFormUrl ? (
                            <> Tavsiya: tayyor ochiq forma sahifasidan foydalaning (<span className="break-all font-mono">{selectedPublicFormUrl}</span>) yoki so'rovni o'z serveringiz orqali imzolab yuboring.</>
                          ) : (
                            <> Tavsiya: so'rovni o'z serveringiz orqali imzolab yuboring.</>
                          )}
                        </p>
                        <pre className="overflow-x-auto rounded-xl border border-neutral-200 bg-neutral-100 p-3 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">{`<form action="${selectedWebhookUrl}" method="POST">
  <input name="name" placeholder="Ism" required />
  <input name="phone" placeholder="Telefon" required />
  <input name="email" placeholder="Email" />
  <!-- Muvaffaqiyatdan keyin qayerga yo'naltirish
       (sozlangan "Muvaffaqiyat sahifasi" bilan bir xil domen bo'lishi shart): -->
  <input type="hidden" name="_redirect" value="${selectedDetail.successRedirectUrl || "https://sizningsayt.uz/rahmat"}" />
  <button type="submit">Yuborish</button>
</form>`}</pre>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          <span className="font-semibold text-neutral-700 dark:text-neutral-300">_redirect</span> — forma yuborilgandan keyin foydalanuvchi shu sahifaga o'tkaziladi, lekin faqat
                          u formada sozlangan muvaffaqiyat sahifasi bilan bir xil domenda (origin) bo'lsa. Aks holda yoki <span className="font-semibold">_redirect</span> bo'lmasa JSON javob qaytariladi.
                          {selectedDetail.successRedirectUrl ? (
                            <> Sozlangan sahifa: <span className="font-mono">{selectedDetail.successRedirectUrl}</span></>
                          ) : (
                            <> Hozircha muvaffaqiyat sahifasi sozlanmagan — redirect ishlamaydi.</>
                          )}
                        </p>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          Qo'shimcha maydonlar (masalan <span className="font-mono">shahar</span>) imzolangan so'rovlarda lid custom field kaliti bo'yicha saqlanadi;
                          kalitsiz rejimda faqat formada sozlangan maydonlar qabul qilinadi.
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
