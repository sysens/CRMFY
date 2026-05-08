'use client'

import useSWR from "swr"
import { Clock3, FileText, GitBranch, ShieldCheck } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"

interface WorkflowExecution {
  id: string
  workflowId: string
  workflowName: string
  status: string
  waitingFor: string | null
  entityType: string | null
  entityId: string | null
  startedAt: string
  completedAt: string | null
}

interface WorkflowExecutionPanelResponse {
  executions: WorkflowExecution[]
}

async function fetchExecutions(url: string): Promise<WorkflowExecutionPanelResponse> {
  const response = await fetch(url, { credentials: "include", cache: "no-store" })
  if (!response.ok) {
    throw new Error("Workflow executionlari yuklanmadi")
  }
  return (await response.json()) as WorkflowExecutionPanelResponse
}

function statusVariant(status: string): "default" | "secondary" | "outline" {
  if (status === "completed") return "default"
  if (status === "waiting") return "secondary"
  return "outline"
}

export function WorkflowExecutionPanel() {
  const { data, error, isLoading } = useSWR("/api/workflows/executions", fetchExecutions)
  const executions = data?.executions ?? []
  const pendingItems = executions.filter((execution) => execution.status === "waiting")

  return (
    <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
      <Card className="border-border/70 shadow-none">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Clock3 className="h-4 w-4 text-indigo-600" />
            Recent Executions
          </CardTitle>
          <CardDescription>Oxirgi ishga tushgan workflow instance’lar.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? <p className="text-sm text-neutral-500 dark:text-neutral-400">Yuklanmoqda...</p> : null}
          {error ? <p className="text-sm text-destructive">{error.message}</p> : null}
          {!isLoading && !error && executions.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">Executionlar hali mavjud emas.</p>
          ) : null}
          {executions.slice(0, 8).map((execution) => (
            <div key={execution.id} className="rounded-xl border border-border/60 px-3 py-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-medium">{execution.workflowName}</p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {execution.entityType || "entity"} • {new Date(execution.startedAt).toLocaleString()}
                  </p>
                </div>
                <Badge variant={statusVariant(execution.status)}>{execution.status}</Badge>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="border-border/70 shadow-none">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Pending Items
          </CardTitle>
          <CardDescription>Approval yoki forma kutayotgan executionlar.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {pendingItems.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">Pending item yo&apos;q.</p>
          ) : null}
          {pendingItems.map((execution) => (
            <div key={execution.id} className="rounded-xl border border-border/60 px-3 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="font-medium">{execution.workflowName}</p>
                  <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                    {execution.waitingFor === "approval" ? <GitBranch className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                    <span>{execution.waitingFor || "waiting"}</span>
                  </div>
                </div>
                <Badge variant="secondary">waiting</Badge>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
