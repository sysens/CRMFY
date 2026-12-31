"use client"

import { Pencil, Play, Plus, Trash2, Zap } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { getActionTitle, RETIRED_TRIGGER_LABELS } from "./automationLabels"
import type { AutomationCatalogItem, AutomationRuleApi, AutomationStage } from "./types"

interface AutomationStageBoardProps {
  canCreate: boolean
  canDelete: boolean
  canEdit: boolean
  catalogItems: AutomationCatalogItem[]
  stages: AutomationStage[]
  activeStageId: string
  rules: AutomationRuleApi[]
  testingRuleId: string | null
  onStageSelect: (stageId: string) => void
  onAdd: (stageId: string) => void
  onDelete: (ruleId: string) => void
  onEdit: (rule: AutomationRuleApi) => void
  onTest: (ruleId: string) => void
  onToggle: (ruleId: string, enabled: boolean) => void
  togglingRuleId: string | null
}

/** Katalogdagi nomi ("Bosqichni o‘zgartirish"); eski yoki qo'lda yaratilgan qoida katalogda bo'lmasligi mumkin */
export function getRuleKindTitle(rule: AutomationRuleApi, catalogItems: AutomationCatalogItem[]): string {
  const actionType = rule.actions[0]?.type
  const matches = catalogItems.filter((item) => item.triggerType === rule.triggerType && item.actionType === actionType)
  const match = matches.find((item) => item.groupKey === rule.groupKey) ?? matches[0]
  return (
    match?.title ??
    (actionType ? getActionTitle(actionType, catalogItems) : RETIRED_TRIGGER_LABELS[rule.triggerType] ?? rule.triggerType)
  )
}

export function AutomationStageBoard({
  activeStageId,
  canCreate,
  canDelete,
  canEdit,
  catalogItems,
  onAdd,
  onDelete,
  onEdit,
  onStageSelect,
  onTest,
  onToggle,
  rules,
  stages,
  testingRuleId,
  togglingRuleId,
}: AutomationStageBoardProps) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex min-h-105 gap-3 p-4">
        {stages.map((stage) => {
          const stageRules = rules.filter((rule) => rule.stageId === stage.id)
          return (
            <section
              key={stage.id}
              className={cn(
                "flex w-[270px] shrink-0 flex-col rounded-2xl border bg-neutral-50 dark:bg-neutral-950 shadow-sm",
                activeStageId === stage.id && "border-primary/50 ring-2 ring-primary/10"
              )}
            >
              <button
                type="button"
                className="border-b border-border px-3 py-3 text-left"
                onClick={() => onStageSelect(stage.id)}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-neutral-950 dark:text-neutral-50">{stage.name}</span>
                  <span className="rounded-full bg-neutral-200 dark:bg-neutral-800 px-2 py-0.5 text-xs text-neutral-500 dark:text-neutral-400">{stageRules.length}</span>
                </div>
              </button>

              <div className="space-y-2 p-3">
                {canCreate ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 w-full border-dashed"
                    onClick={() => onAdd(stage.id)}
                  >
                    <Plus className="mr-2 size-4" /> Robot yoki trigger
                  </Button>
                ) : null}

                {stageRules.map((rule) => (
                  <div key={rule.id} className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-3 shadow-sm">
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">{rule.name || getRuleKindTitle(rule, catalogItems)}</p>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          {rule.kind === "trigger" ? "Trigger" : "Robot"}
                        </p>
                      </div>
                      <Switch
                        aria-label={`Faol: ${rule.name || getRuleKindTitle(rule, catalogItems)}`}
                        checked={rule.enabled}
                        disabled={!canEdit || togglingRuleId === rule.id}
                        onCheckedChange={(enabled) => onToggle(rule.id, enabled)}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-[11px] text-primary" title={getRuleKindTitle(rule, catalogItems)}>
                        <Zap className="size-3 shrink-0" />
                        <span className="truncate">{getRuleKindTitle(rule, catalogItems)}</span>
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {canEdit ? (
                          <>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-7"
                              disabled={testingRuleId === rule.id}
                              onClick={() => onTest(rule.id)}
                              aria-label="Test rejimi"
                            >
                              <Play className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-7"
                              onClick={() => onEdit(rule)}
                              aria-label="Tahrirlash"
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                          </>
                        ) : null}
                        {canDelete ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-7 text-neutral-500 dark:text-neutral-400 hover:text-destructive"
                            onClick={() => onDelete(rule.id)}
                            aria-label="O‘chirish"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )
        })}
      </div>
    </ScrollArea>
  )
}
