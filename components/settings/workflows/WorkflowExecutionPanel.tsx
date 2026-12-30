'use client'

import useSWR from "swr"
import { Clock3 } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { PendingWorkflowRequests } from "@/components/workflows/PendingWorkflowRequests"
import { formatUzDate } from "@/lib/shared/uz-date"
import { WORKFLOW_ENTITY_LABELS } from "@/lib/shared/workflow-fields"
import { fetchWithNetworkError } from "@/lib/client/error-handling"

interface WorkflowExecution {
  id: string
  workflowId: string
  workflowName: string
  status: string
  entityType: string | null
  entityId: string | null
  startedAt: string
  completedAt: string | null
  error: string | null
}

const STATUS_LABELS: Record<string, string> = {
  running: "Bajarilmoqda",
  waiting: "Kutilmoqda",
  completed: "Yakunlandi",
  failed: "Xato",
}

interface WorkflowExecutionPanelResponse {
  executions: WorkflowExecution[]
}

async function fetchExecutions(url: string): Promise<WorkflowExecutionPanelResponse> {
  const response = await fetchWithNetworkError(url, { credentials: "include", cache: "no-store" })
  if (!response.ok) {
    throw new Error("Workflow tarixi yuklanmadi")
  }
  return (await response.json()) as WorkflowExecutionPanelResponse
}

function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "completed") return "default"
  if (status === "failed") return "destructive"
  if (status === "waiting") return "secondary"
  return "outline"
}

export function WorkflowExecutionPanel() {
  const { data, error, isLoading } = useSWR("/api/workflows/executions", fetchExecutions)
  const executions = data?.executions ?? []

  return (
    <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
      <Card className="border-border/70 shadow-none">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Clock3 className="h-4 w-4 text-indigo-600" />
            So&apos;nggi ishga tushishlar
          </CardTitle>
          <CardDescription>Workflow&apos;lar oxirgi marta qachon va qanday natija bilan ishlagani.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? <p className="text-sm text-neutral-500 dark:text-neutral-400">Yuklanmoqda...</p> : null}
          {error ? <p className="text-sm text-destructive">{error.message}</p> : null}
          {!isLoading && !error && executions.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">Hali birorta workflow ishga tushmagan.</p>
          ) : null}
          {executions.slice(0, 8).map((execution) => (
            <div key={execution.id} className="rounded-xl border border-border/60 px-3 py-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-medium">{execution.workflowName}</p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {WORKFLOW_ENTITY_LABELS[execution.entityType ?? ""] ?? "Yozuv"} • {formatUzDate(execution.startedAt, { time: true, year: true })}
                  </p>
                </div>
                <Badge variant={statusVariant(execution.status)}>
                  {STATUS_LABELS[execution.status] ?? execution.status}
                </Badge>
              </div>
              {execution.error ? (
                <p className="mt-2 break-words text-xs text-destructive">{execution.error}</p>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <PendingWorkflowRequests
        className="border-border/70 shadow-none"
        emptyText="Javobingizni kutayotgan so'rov yo'q."
      />
    </div>
  )
}
