'use client'

import Link from "next/link"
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
  entityTitle?: string | null
  startedAt: string
  completedAt: string | null
  error: string | null
  answers?: Array<{
    id: string
    title: string | null
    decision: string | null
    text: string | null
    userName: string | null
    answeredAt: string | null
  }>
}

/** Yozuvni `?id=` bilan ochadigan doskalar */
const ENTITY_PAGES: Record<string, string> = {
  deal: "/deals",
  lead: "/leads",
  application: "/applications",
}

const DECISION_LABELS: Record<string, string> = {
  approved: "tasdiqlandi",
  rejected: "rad etildi",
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
    throw new Error("Jarayonlar tarixi yuklanmadi")
  }
  return (await response.json()) as WorkflowExecutionPanelResponse
}

function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "completed") return "default"
  if (status === "failed") return "destructive"
  if (status === "waiting") return "secondary"
  return "outline"
}

/** "Bitim: Kirish bitimi"; nomi topilsa (yozuv o'chirilmagan) havola bo'ladi. */
function ExecutionRecord({ entityType, entityId, entityTitle }: WorkflowExecution) {
  const label = WORKFLOW_ENTITY_LABELS[entityType ?? ""] ?? "Yozuv"
  const page = ENTITY_PAGES[entityType ?? ""]
  if (!entityTitle) return <>{label}</>
  if (!page || !entityId) return <>{label}: {entityTitle}</>
  return (
    <>
      {label}:{" "}
      <Link
        href={`${page}?id=${encodeURIComponent(entityId)}`}
        className="font-medium text-neutral-950 underline-offset-4 hover:underline dark:text-neutral-50"
      >
        {entityTitle}
      </Link>
    </>
  )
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
          <CardDescription>Jarayonlar oxirgi marta qachon va qanday natija bilan ishlagani.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? <p className="text-sm text-neutral-500 dark:text-neutral-400">Yuklanmoqda...</p> : null}
          {error ? <p className="text-sm text-destructive">{error.message}</p> : null}
          {!isLoading && !error && executions.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">Hali birorta jarayon ishga tushmagan.</p>
          ) : null}
          {executions.slice(0, 8).map((execution) => (
            <div key={execution.id} className="rounded-xl border border-border/60 px-3 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{execution.workflowName}</p>
                  <p className="break-words text-xs text-neutral-500 dark:text-neutral-400">
                    <ExecutionRecord {...execution} /> • {formatUzDate(execution.startedAt, { time: true, year: true })}
                  </p>
                </div>
                <Badge variant={statusVariant(execution.status)}>
                  {STATUS_LABELS[execution.status] ?? execution.status}
                </Badge>
              </div>
              {execution.answers?.map((answer) => (
                <p key={answer.id} className="mt-2 whitespace-pre-wrap break-words text-xs">
                  <span className="font-medium">{answer.title || (answer.decision ? "Tasdiqlash" : "Forma")}</span>
                  {": "}
                  {[answer.decision ? (DECISION_LABELS[answer.decision] ?? answer.decision) : null, answer.text]
                    .filter(Boolean)
                    .join(", izoh: ") || "javob bo'sh"}
                  <span className="text-neutral-500 dark:text-neutral-400">
                    {answer.userName ? ` • ${answer.userName}` : null}
                    {answer.answeredAt ? ` • ${formatUzDate(answer.answeredAt, { time: true, year: true })}` : null}
                  </span>
                </p>
              ))}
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
