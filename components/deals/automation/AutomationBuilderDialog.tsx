"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Bot, Loader2, Search, TestTube2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { useAttemptClose } from "@/components/shared/use-attempt-close"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  createAutomationRule,
  deleteAutomationRule,
  fetchAutomationCatalog,
  fetchAutomationRules,
  fetchAutomationTestRuns,
  runAutomationDryTest,
  updateAutomationRule,
} from "./api"
import { AutomationCatalogPanel } from "./AutomationCatalogPanel"
import { AutomationRuleForm } from "./AutomationRuleForm"
import { AutomationStageBoard, getRuleKindTitle } from "./AutomationStageBoard"
import { AutomationTestLogs } from "./AutomationTestLogs"
import {
  DEAL_STORED_TOKENS,
  getAutomationTemplateTokens,
  isCatalogItemAvailable,
  toEntityCatalogItem,
  type AutomationEntityType,
} from "./automationEntityContext"
import type {
  AutomationCatalogGroup,
  AutomationCatalogGroupKey,
  AutomationCatalogItem,
  AutomationConfigRecord,
  AutomationDraft,
  AutomationRuleApi,
  AutomationRunApi,
  AutomationStage,
} from "./types"

interface AutomationBuilderDialogProps {
  open: boolean
  pipelineId: string
  pipelineName?: string
  stages: AutomationStage[]
  initialStageId?: string | null
  onOpenChange: (open: boolean) => void
  /** "lead" bo'lsa katalogda faqat lid robotlari uchun xavfsiz amallar ko'rsatiladi */
  entityType?: AutomationEntityType
  /** Ruxsati yo'q amallar ko'rsatilmaydi (server baribir 403 qaytaradi) */
  canCreate?: boolean
  canEdit?: boolean
  canDelete?: boolean
}

const DEFAULT_GROUP: AutomationCatalogGroupKey = "new"

function withStageTriggerConfig(item: AutomationCatalogItem, stageId: string) {
  if (item.triggerType === "stage_entry" || item.triggerType === "time_based") {
    return { ...item.defaultTriggerConfig, stageId }
  }
  return { ...item.defaultTriggerConfig }
}

export function AutomationBuilderDialog({
  canCreate = true,
  canDelete = true,
  canEdit = true,
  entityType = "deal",
  initialStageId,
  onOpenChange,
  open,
  pipelineId,
  pipelineName,
  stages,
}: AutomationBuilderDialogProps) {
  const [groups, setGroups] = useState<AutomationCatalogGroup[]>([])
  const [items, setItems] = useState<AutomationCatalogItem[]>([])
  const templateTokens = [...getAutomationTemplateTokens(entityType), ...(entityType === "deal" ? DEAL_STORED_TOKENS : [])]

  // Lid boardida server faqat xavfsiz amallarni qabul qiladi — katalogni shunga moslaymiz.
  const availableItems = useMemo(
    () => items.filter((item) => isCatalogItemAvailable(item, entityType)).map((item) => toEntityCatalogItem(item, entityType)),
    [entityType, items]
  )
  const availableGroups = useMemo(
    () =>
      entityType === "lead"
        ? groups.filter((group) => availableItems.some((item) => item.groupKey === group.key))
        : groups,
    [availableItems, entityType, groups]
  )
  const [rules, setRules] = useState<AutomationRuleApi[]>([])
  const [runs, setRuns] = useState<AutomationRunApi[]>([])
  const [activeGroup, setActiveGroup] = useState<AutomationCatalogGroupKey>(DEFAULT_GROUP)
  const [activeStageId, setActiveStageId] = useState(initialStageId ?? "")
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [draft, setDraft] = useState<AutomationDraft | null>(null)
  const [openedDraft, setOpenedDraft] = useState<AutomationDraft | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testingRuleId, setTestingRuleId] = useState<string | null>(null)
  const [togglingRuleId, setTogglingRuleId] = useState<string | null>(null)
  const { confirmAsync } = useConfirmDialog()
  const openDraft = (next: AutomationDraft) => {
    setDraft(next)
    setOpenedDraft(next)
  }
  const attemptCloseDraft = useAttemptClose(JSON.stringify(draft) !== JSON.stringify(openedDraft), () => setDraft(null))
  const effectiveActiveGroup = availableGroups.some((group) => group.key === activeGroup)
    ? activeGroup
    : availableGroups[0]?.key ?? activeGroup

  const activeStage = useMemo(
    () => stages.find((stage) => stage.id === activeStageId) ?? stages[0] ?? null,
    [activeStageId, stages]
  )

  const loadData = useCallback(
    () =>
      Promise.all([fetchAutomationCatalog(), fetchAutomationRules(pipelineId), fetchAutomationTestRuns()])
        .then(([catalog, ruleList, testRuns]) => {
          setGroups(catalog.groups)
          setItems(catalog.items)
          // Server yangi robotni birinchi beradi, ishga tushish tartibi esa teskari (triggers.ts): avval qo‘shilgani avval
          setRules(
            [...ruleList].sort((a, b) => a.sortOrder - b.sortOrder || Date.parse(a.createdAt) - Date.parse(b.createdAt))
          )
          setRuns(testRuns)
        })
        .catch((error: unknown) => {
          toast.error(error instanceof Error ? error.message : "Robotlar yuklanmadi")
        })
        .finally(() => setLoading(false)),
    [pipelineId]
  )

  // stages bu yerda ishlatilmaydi: boardlar uni har renderda yangi massiv qilib beradi.
  const loadKey = open ? `${pipelineId}|${initialStageId ?? ""}` : null
  const [prevLoadKey, setPrevLoadKey] = useState<string | null>(null)
  if (loadKey !== prevLoadKey) {
    setPrevLoadKey(loadKey)
    if (open) {
      setActiveStageId(initialStageId ?? "")
      if (pipelineId) setLoading(true)
    }
  }

  useEffect(() => {
    if (open && pipelineId) void loadData()
  }, [initialStageId, loadData, open, pipelineId])

  const handleAdd = (stageId: string) => {
    setActiveStageId(stageId)
    setCatalogOpen(true)
    setDraft(null)
  }

  const handleSelectItem = (item: AutomationCatalogItem) => {
    if (!activeStage) return
    openDraft({
      stage: activeStage,
      name: item.title,
      kind: item.kind,
      groupKey: item.groupKey,
      triggerType: item.triggerType,
      triggerConfigJson: withStageTriggerConfig(item, activeStage.id),
      actionType: item.actionType,
      actionConfigJson: { ...(item.defaultActionConfig ?? {}) },
      enabled: true,
    })
    setCatalogOpen(false)
  }

  const handleSave = async () => {
    if (!draft) return
    setSaving(true)
    try {
      const settings = {
        name: draft.name.trim(),
        triggerType: draft.triggerType,
        triggerConfigJson: draft.triggerConfigJson,
        enabled: draft.enabled,
        actions: draft.actionType
          ? [{ type: draft.actionType, configJson: draft.actionConfigJson, order: 0 }]
          : [],
      }
      if (draft.ruleId) {
        // Forma birinchi amalni ko‘rsatadi (triggerda — hech birini); ko‘rsatilmagan amallar saqlanib qolsin.
        const shown = settings.actions.length
        const otherActions = rules.find((rule) => rule.id === draft.ruleId)?.actions.slice(shown) ?? []
        await updateAutomationRule(draft.ruleId, {
          ...settings,
          actions: [
            ...settings.actions,
            ...otherActions.map(({ type, configJson }, index) => ({ type, configJson, order: index + shown })),
          ],
        })
      } else {
        await createAutomationRule({
          ...settings,
          pipelineId,
          stageId: draft.stage.id,
          kind: draft.kind,
          groupKey: draft.groupKey,
        })
      }
      toast.success("Robot saqlandi")
      setDraft(null)
      setLoading(true)
      await loadData()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Robot saqlanmadi")
    } finally {
      setSaving(false)
    }
  }

  const handleEdit = (rule: AutomationRuleApi) => {
    const stage = stages.find((item) => item.id === rule.stageId)
    if (!stage) return
    const action = rule.kind === "trigger" ? undefined : rule.actions[0]
    const actionConfigJson: AutomationConfigRecord = { ...(action?.configJson ?? {}) }
    // Sozlamalarda tanlangan yagona qabul qiluvchi formada ko‘rinmaydi, lekin serverda recipientType'dan ustun turadi.
    if (typeof actionConfigJson.recipientId === "string" && actionConfigJson.recipientId) {
      actionConfigJson.recipientType = "specific_users"
      actionConfigJson.recipientUserIds = [actionConfigJson.recipientId]
      delete actionConfigJson.recipientId
    }
    openDraft({
      ruleId: rule.id,
      stage,
      name: rule.name || getRuleKindTitle(rule, items),
      kind: rule.kind,
      groupKey: rule.groupKey ?? DEFAULT_GROUP,
      triggerType: rule.triggerType,
      triggerConfigJson: { ...rule.triggerConfigJson },
      actionType: action?.type,
      actionConfigJson,
      enabled: rule.enabled,
    })
  }

  const handleToggle = async (ruleId: string, enabled: boolean) => {
    setTogglingRuleId(ruleId)
    try {
      await updateAutomationRule(ruleId, { enabled })
      setRules((current) => current.map((rule) => (rule.id === ruleId ? { ...rule, enabled } : rule)))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Robot holati o‘zgarmadi")
    } finally {
      setTogglingRuleId(null)
    }
  }

  const handleDelete = async (ruleId: string) => {
    const rule = rules.find((item) => item.id === ruleId)
    const confirmed = await confirmAsync({
      title: "Robotni o‘chirish",
      message: `«${rule ? rule.name || getRuleKindTitle(rule, items) : "Robot"}» o‘chirilsinmi? Uni qaytarib bo‘lmaydi.`,
      confirmLabel: "O‘chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    try {
      await deleteAutomationRule(ruleId)
      toast.success("Robot o‘chirildi")
      setRules((current) => current.filter((rule) => rule.id !== ruleId))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Robot o‘chirilmadi")
    }
  }

  const handleTest = async (ruleId: string) => {
    setTestingRuleId(ruleId)
    try {
      const run = await runAutomationDryTest(ruleId)
      if (run.status === "failed") {
        toast.error("Test muvaffaqiyatsiz: robot sozlamalarida xato bor. Tafsilotlar «Test loglar» bo‘limida.")
      } else if (run.status === "skipped") {
        const reasons = new Set(run.steps.filter((step) => step.status === "skipped").map((step) => step.error))
        toast.warning(`Robot hozir ishga tushsa, bajarilmaydi: ${[...reasons].join("; ")}`)
      } else {
        toast.success("Sozlamalar to‘g‘ri (hech narsa yuborilmadi)")
      }
      setRuns((current) => [run, ...current])
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Test rejimi ishlamadi")
    } finally {
      setTestingRuleId(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[calc(100vh-64px)] w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100vw-200px)] sm:max-w-[calc(100vw-200px)]">
        <DialogHeader className="border-b border-border bg-neutral-50 dark:bg-neutral-900 py-4 pl-5 pr-14">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <DialogTitle className="flex items-center gap-2 text-xl">
                <Bot className="size-5 text-primary" /> Robotlar
              </DialogTitle>
              <DialogDescription>
                {pipelineName ?? "Tanlangan voronka"} bosqichlari uchun robot va triggerlar.
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <TestTube2 className="size-3.5" /> Test rejimi xavfsiz
              </span>
              {canCreate ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setCatalogOpen((value) => !value)}>
                  <Search className="mr-2 size-4" /> Katalog
                </Button>
              ) : null}
            </div>
          </div>
        </DialogHeader>

        {loading ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="size-6 animate-spin text-neutral-500 dark:text-neutral-400" />
          </div>
        ) : (
          <Tabs defaultValue="rules" className="flex min-h-0 flex-1 flex-col gap-0">
            <div className="overflow-x-auto border-b border-border px-4 py-2">
              <TabsList>
                <TabsTrigger value="rules">Avtomatlashtirish qoidalari</TabsTrigger>
                <TabsTrigger value="variables">O‘zgaruvchilar</TabsTrigger>
                <TabsTrigger value="logs">Test loglar</TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="rules" className="flex min-h-0 flex-1 flex-col">
              {catalogOpen ? (
                <AutomationCatalogPanel
                  activeGroup={effectiveActiveGroup}
                  groups={availableGroups}
                  items={availableItems}
                  searchQuery={searchQuery}
                  onGroupChange={setActiveGroup}
                  onSearchChange={setSearchQuery}
                  onSelectItem={handleSelectItem}
                />
              ) : (
                <AutomationStageBoard
                  activeStageId={activeStage?.id ?? ""}
                  canCreate={canCreate}
                  canDelete={canDelete}
                  canEdit={canEdit}
                  catalogItems={items}
                  rules={rules}
                  stages={stages}
                  testingRuleId={testingRuleId}
                  togglingRuleId={togglingRuleId}
                  onAdd={handleAdd}
                  onDelete={handleDelete}
                  onEdit={handleEdit}
                  onStageSelect={setActiveStageId}
                  onTest={handleTest}
                  onToggle={handleToggle}
                />
              )}
            </TabsContent>

            <TabsContent value="variables" className="space-y-3 p-6 text-sm text-neutral-500 dark:text-neutral-400">
              <p>Robot matnlarida (xabar, SMS, izoh, vazifa tavsifi) quyidagi tokenlardan foydalanish mumkin:</p>
              <ul className="grid gap-2 sm:grid-cols-2">
                {templateTokens.map((item) => (
                  <li key={item.token} className="flex items-center gap-2">
                    <code className="rounded bg-neutral-200 px-1.5 py-0.5 font-mono text-xs text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                      {item.token}
                    </code>
                    <span>{item.label}</span>
                  </li>
                ))}
              </ul>
            </TabsContent>
            <TabsContent value="logs" className="flex min-h-0 flex-col">
              <AutomationTestLogs catalogItems={items} rules={rules} runs={runs} stages={stages} />
            </TabsContent>
          </Tabs>
        )}

        <Dialog
          open={Boolean(draft)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen && !saving) void attemptCloseDraft()
          }}
        >
          <DialogContent className="max-h-[calc(100vh-96px)] w-[min(840px,calc(100vw-2rem))] max-w-[min(840px,calc(100vw-2rem))] overflow-y-auto p-0">
            <DialogHeader className="sr-only">
              <DialogTitle>Robotni sozlash</DialogTitle>
              <DialogDescription>Tanlangan bosqich uchun robot yoki trigger sozlamalari.</DialogDescription>
            </DialogHeader>
            {draft ? (
              <AutomationRuleForm
                draft={draft}
                entityType={entityType}
                hiddenActionCount={
                  (rules.find((rule) => rule.id === draft.ruleId)?.actions.length ?? 0) - (draft.ruleId && draft.actionType ? 1 : 0)
                }
                saving={saving}
                stage={draft.stage}
                onCancel={() => void attemptCloseDraft()}
                onDraftChange={(update) => setDraft((current) => current && update(current))}
                onSave={handleSave}
              />
            ) : null}
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  )
}
