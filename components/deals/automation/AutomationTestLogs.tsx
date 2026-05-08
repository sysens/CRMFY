"use client"

import { ScrollArea } from "@/components/ui/scroll-area"
import type { AutomationRunApi } from "./types"

interface AutomationTestLogsProps {
  runs: AutomationRunApi[]
}

export function AutomationTestLogs({ runs }: AutomationTestLogsProps) {
  return (
    <ScrollArea className="min-h-0 flex-1 border-t border-border">
      <div className="space-y-3 p-4">
        {runs.map((run) => (
          <div key={run.id} className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Test run: {run.id}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {new Date(run.startedAt).toLocaleString("uz-UZ")} · {run.mode} · {run.status}
                </p>
              </div>
              <span className="rounded-full bg-neutral-200 dark:bg-neutral-800 px-2 py-1 text-xs text-neutral-500 dark:text-neutral-400">
                {run.steps.length} step
              </span>
            </div>
            <div className="space-y-2">
              {run.steps.map((step) => (
                <div key={step.id} className="rounded-lg bg-neutral-200/50 dark:bg-neutral-800/50 px-3 py-2 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{step.actionType}</span>
                    <span className="text-xs text-neutral-500 dark:text-neutral-400">{step.status}</span>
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
        {runs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-neutral-50 dark:bg-neutral-950 p-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
            Hali test log yo‘q. Robot kartasidagi play tugmasini bosing.
          </div>
        ) : null}
      </div>
    </ScrollArea>
  )
}
