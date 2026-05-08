"use client"

import { Play, Plus, Trash2, Zap } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import type { AutomationRuleApi, AutomationStage } from "./types"

interface AutomationStageBoardProps {
  stages: AutomationStage[]
  activeStageId: string
  rules: AutomationRuleApi[]
  testingRuleId: string | null
  onStageSelect: (stageId: string) => void
  onAdd: (stageId: string) => void
  onDelete: (ruleId: string) => void
  onTest: (ruleId: string) => void
}

function getRuleTitle(rule: AutomationRuleApi): string {
  if (rule.name) return rule.name
  const actionType = rule.actions[0]?.type
  return actionType ? `${rule.triggerType} → ${actionType}` : rule.triggerType
}

export function AutomationStageBoard({
  activeStageId,
  onAdd,
  onDelete,
  onStageSelect,
  onTest,
  rules,
  stages,
  testingRuleId,
}: AutomationStageBoardProps) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex min-h-[420px] gap-3 p-4">
        {stages.map((stage) => {
          const stageRules = rules.filter((rule) => rule.stageId === stage.id)
          return (
            <section
              key={stage.id}
              className={cn(
                "flex w-[270px] shrink-0 flex-col rounded-2xl border bg-neutral-50 dark:bg-neutral-950 shadow-sm",
                activeStageId === stage.id && "border-orange-500/50 ring-2 ring-primary/10"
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
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 w-full border-dashed"
                  onClick={() => onAdd(stage.id)}
                >
                  <Plus className="mr-2 size-4" /> Robot yoki trigger
                </Button>

                {stageRules.map((rule) => (
                  <div key={rule.id} className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-3 shadow-sm">
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">{getRuleTitle(rule)}</p>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          {rule.kind === "trigger" ? "Trigger" : "Robot"} · {rule.triggerType}
                        </p>
                      </div>
                      <span className={cn("size-2 rounded-full", rule.enabled ? "bg-emerald-500" : "bg-neutral-500")} />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/10 px-2 py-1 text-[11px] text-orange-500">
                        <Zap className="size-3" />
                        {rule.actions[0]?.type ?? "stage move"}
                      </span>
                      <div className="flex items-center gap-1">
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
                          className="size-7 text-neutral-500 dark:text-neutral-400 hover:text-destructive"
                          onClick={() => onDelete(rule.id)}
                          aria-label="O‘chirish"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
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
