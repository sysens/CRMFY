"use client"

import { ScrollArea } from "@/components/ui/scroll-area"
import { formatUzDate } from "@/lib/shared/uz-date"
import { getActionTitle } from "./automationLabels"
import { getRuleKindTitle } from "./AutomationStageBoard"
import type { AutomationCatalogItem, AutomationRuleApi, AutomationRunApi, AutomationStage } from "./types"

const STATUS_LABELS: Record<string, string> = {
  completed: "Muvaffaqiyatli",
  failed: "Xato",
  invalid: "Sozlama noto‘g‘ri",
  skipped: "O‘tkazib yuborildi",
  running: "Bajarilmoqda",
}

interface AutomationTestLogsProps {
  catalogItems: AutomationCatalogItem[]
  /** Joriy voronka robotlari: boshqa voronka testlari ko‘rsatilmaydi */
  rules: AutomationRuleApi[]
  runs: AutomationRunApi[]
  stages: AutomationStage[]
}

export function AutomationTestLogs({ catalogItems, rules, runs, stages }: AutomationTestLogsProps) {
  const pipelineRuns = runs.flatMap((run) => {
    const rule = rules.find((item) => item.id === run.ruleId)
    if (!rule) return []
    const stageName = stages.find((stage) => stage.id === rule.stageId)?.name
    return [{ run, title: [rule.name || getRuleKindTitle(rule, catalogItems), stageName].filter(Boolean).join(" · ") }]
  })

  return (
    <ScrollArea className="min-h-0 flex-1 border-t border-border">
      <div className="space-y-3 p-4">
        {pipelineRuns.map(({ run, title }) => (
          <div key={run.id} className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                  {title}
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {formatUzDate(run.startedAt, { time: true })} · {STATUS_LABELS[run.status] ?? run.status}
                </p>
              </div>
              <span className="rounded-full bg-neutral-200 dark:bg-neutral-800 px-2 py-1 text-xs text-neutral-500 dark:text-neutral-400">
                {run.steps.length} ta qadam
              </span>
            </div>
            <div className="space-y-2">
              {run.steps.map((step) => (
                <div key={step.id} className="rounded-lg bg-neutral-200/50 dark:bg-neutral-800/50 px-3 py-2 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      {step.actionType === "trigger_stage_move"
                        ? "Bosqichga o‘tkazish"
                        : getActionTitle(step.actionType, catalogItems)}
                    </span>
                    <span className="text-xs text-neutral-500 dark:text-neutral-400">{STATUS_LABELS[step.status] ?? step.status}</span>
                  </div>
                  {step.outputJson?.summary ? (
                    <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{String(step.outputJson.summary)}</p>
                  ) : null}
                  {step.error ? <p className="mt-1 text-xs text-destructive">{step.error}</p> : null}
                </div>
              ))}
            </div>
          </div>
        ))}
        {pipelineRuns.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-neutral-50 dark:bg-neutral-950 p-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
            Hali test natijasi yo‘q. Robot kartasidagi “Test rejimi” tugmasini bosing.
          </div>
        ) : null}
      </div>
    </ScrollArea>
  )
}
