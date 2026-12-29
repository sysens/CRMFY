"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Bot, Loader2, Search, TestTube2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  createAutomationRule,
  deleteAutomationRule,
  fetchAutomationCatalog,
  fetchAutomationRules,
  fetchAutomationTestRuns,
  runAutomationDryTest,
} from "./api"
import { AutomationCatalogPanel } from "./AutomationCatalogPanel"
import { AutomationRuleForm } from "./AutomationRuleForm"
import { AutomationStageBoard } from "./AutomationStageBoard"
import { AutomationTestLogs } from "./AutomationTestLogs"
import {
  getAutomationTemplateTokens,
  isCatalogItemAvailable,
  type AutomationEntityType,
} from "./automationEntityContext"
import type {
  AutomationCatalogGroup,
  AutomationCatalogGroupKey,
  AutomationCatalogItem,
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
}

const DEFAULT_GROUP: AutomationCatalogGroupKey = "new"

function withStageTriggerConfig(item: AutomationCatalogItem, stageId: string) {
  if (item.triggerType === "stage_entry" || item.triggerType === "time_based") {
    return { ...item.defaultTriggerConfig, stageId }
  }
  return { ...item.defaultTriggerConfig }
}

export function AutomationBuilderDialog({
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
  const templateTokens = getAutomationTemplateTokens(entityType)

  // Lid boardida server faqat xavfsiz amallarni qabul qiladi — katalogni shunga moslaymiz.
  const availableItems = useMemo(
    () => items.filter((item) => isCatalogItemAvailable(item, entityType)),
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
  const [activeStageId, setActiveStageId] = useState(initialStageId ?? stages[0]?.id ?? "")
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [draft, setDraft] = useState<AutomationDraft | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testingRuleId, setTestingRuleId] = useState<string | null>(null)
  const effectiveActiveGroup = availableGroups.some((group) => group.key === activeGroup)
    ? activeGroup
    : availableGroups[0]?.key ?? activeGroup

  const activeStage = useMemo(
    () => stages.find((stage) => stage.id === activeStageId) ?? stages[0] ?? null,
    [activeStageId, stages]
  )

  const loadData = useCallback(async () => {
    if (!open || !pipelineId) return
    setLoading(true)
    try {
      const [catalog, ruleList, testRuns] = await Promise.all([
        fetchAutomationCatalog(),
        fetchAutomationRules(pipelineId),
        fetchAutomationTestRuns(),
      ])
      setGroups(catalog.groups)
      setItems(catalog.items)
      setRules(ruleList)
      setRuns(testRuns)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Automation ma’lumotlari yuklanmadi")
    } finally {
      setLoading(false)
    }
  }, [open, pipelineId])

  useEffect(() => {
    if (open) {
      setActiveStageId(initialStageId ?? stages[0]?.id ?? "")
      void loadData()
    }
  }, [initialStageId, loadData, open, stages])

  const handleAdd = (stageId: string) => {
    setActiveStageId(stageId)
    setCatalogOpen(true)
    setDraft(null)
  }

  const handleSelectItem = (item: AutomationCatalogItem) => {
    const stageId = activeStageId || stages[0]?.id
    if (!stageId) return
    setDraft({
      name: item.title,
      kind: item.kind,
      groupKey: item.groupKey,
      triggerType: item.triggerType,
      triggerConfigJson: withStageTriggerConfig(item, stageId),
      actionType: item.actionType,
      actionConfigJson: { ...(item.defaultActionConfig ?? {}) },
      enabled: true,
    })
    setCatalogOpen(false)
  }

  const handleSave = async () => {
    if (!draft || !activeStage) return
    setSaving(true)
    try {
      await createAutomationRule({
        pipelineId,
        stageId: activeStage.id,
        name: draft.name.trim(),
        kind: draft.kind,
        groupKey: draft.groupKey,
        triggerType: draft.triggerType,
        triggerConfigJson: draft.triggerConfigJson,
        enabled: draft.enabled,
        actions: draft.actionType
          ? [{ type: draft.actionType, configJson: draft.actionConfigJson, order: 0 }]
          : [],
      })
      toast.success("Robot saqlandi")
      setDraft(null)
      await loadData()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Robot saqlanmadi")
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (ruleId: string) => {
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
      toast.success("Test rejimi ishga tushdi")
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
        <DialogHeader className="border-b border-border bg-neutral-50 dark:bg-neutral-900 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <DialogTitle className="flex items-center gap-2 text-xl">
                <Bot className="size-5 text-orange-500" /> Robotlar
              </DialogTitle>
              <DialogDescription>
                {pipelineName ?? "Tanlangan voronka"} uchun stage-based robot va triggerlar.
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700">
                <TestTube2 className="size-3.5" /> Test rejimi xavfsiz
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => setCatalogOpen((value) => !value)}>
                <Search className="mr-2 size-4" /> Katalog
              </Button>
            </div>
          </div>
        </DialogHeader>

        {loading ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="size-6 animate-spin text-neutral-500 dark:text-neutral-400" />
          </div>
        ) : (
          <Tabs defaultValue="rules" className="flex min-h-0 flex-1 flex-col gap-0">
            <div className="border-b border-border px-4 py-2">
              <TabsList>
                <TabsTrigger value="rules">Otomasyon qoidalari</TabsTrigger>
                <TabsTrigger value="variables">O‘zgaruvchilar</TabsTrigger>
                <TabsTrigger value="constants">Doimiy qiymatlar</TabsTrigger>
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
                  activeStageId={activeStageId}
                  rules={rules}
                  stages={stages}
                  testingRuleId={testingRuleId}
                  onAdd={handleAdd}
                  onDelete={handleDelete}
                  onStageSelect={setActiveStageId}
                  onTest={handleTest}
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
            <TabsContent value="constants" className="p-6 text-sm text-neutral-500 dark:text-neutral-400">
              Doimiy qiymatlar v1’da key-value contract sifatida saqlanadi; full formula engine keyingi iteratsiyaga qoldirildi.
            </TabsContent>
            <TabsContent value="logs" className="flex min-h-0 flex-col">
              <AutomationTestLogs runs={runs} />
            </TabsContent>
          </Tabs>
        )}

        <Dialog
          open={Boolean(draft && activeStage)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen && !saving) {
              setDraft(null)
            }
          }}
        >
          <DialogContent className="max-h-[calc(100vh-96px)] w-[min(840px,calc(100vw-2rem))] max-w-[min(840px,calc(100vw-2rem))] overflow-y-auto p-0">
            <DialogHeader className="sr-only">
              <DialogTitle>Robotni sozlash</DialogTitle>
              <DialogDescription>Tanlangan bosqich uchun robot yoki trigger sozlamalari.</DialogDescription>
            </DialogHeader>
            {draft && activeStage ? (
              <AutomationRuleForm
                draft={draft}
                entityType={entityType}
                saving={saving}
                stage={activeStage}
                onCancel={() => setDraft(null)}
                onDraftChange={setDraft}
                onSave={handleSave}
              />
            ) : null}
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  )
}
