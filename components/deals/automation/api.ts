import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import type {
  AutomationCatalogGroup,
  AutomationCatalogItem,
  AutomationConfigRecord,
  AutomationDraft,
  AutomationRuleApi,
  AutomationRunApi,
} from "./types"

interface CatalogResponse {
  groups: AutomationCatalogGroup[]
  items: AutomationCatalogItem[]
}

interface CreateRulePayload {
  pipelineId: string
  stageId: string
  name: string
  kind: AutomationDraft["kind"]
  groupKey: AutomationDraft["groupKey"]
  triggerType: AutomationDraft["triggerType"]
  triggerConfigJson: AutomationConfigRecord
  enabled: boolean
  actions: Array<{
    type: NonNullable<AutomationDraft["actionType"]>
    configJson: AutomationConfigRecord
    order: number
  }>
}

export async function fetchAutomationCatalog(): Promise<CatalogResponse> {
  const res = await fetch("/api/automations/catalog")
  if (!res.ok) throw new Error("Automation catalogni yuklab bo‘lmadi")
  return (await res.json()) as CatalogResponse
}

export async function fetchAutomationRules(pipelineId: string): Promise<AutomationRuleApi[]> {
  const res = await fetch(`/api/automations/rules?pipelineId=${encodeURIComponent(pipelineId)}`)
  if (!res.ok) throw new Error("Automation qoidalarni yuklab bo‘lmadi")
  return (await res.json()) as AutomationRuleApi[]
}

export async function fetchAutomationTestRuns(ruleId?: string): Promise<AutomationRunApi[]> {
  const query = ruleId ? `?ruleId=${encodeURIComponent(ruleId)}` : ""
  const res = await fetch(`/api/automations/test-runs${query}`)
  if (!res.ok) throw new Error("Test loglarni yuklab bo‘lmadi")
  return (await res.json()) as AutomationRunApi[]
}

export async function createAutomationRule(payload: CreateRulePayload): Promise<AutomationRuleApi> {
  const res = await fetchWithCsrf("/api/automations/rules", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const data = (await res.json().catch(() => ({ error: "Automation qoida yaratilmadi" }))) as { error?: string }
    throw new Error(data.error ?? "Automation qoida yaratilmadi")
  }
  return (await res.json()) as AutomationRuleApi
}

export async function deleteAutomationRule(id: string): Promise<void> {
  const res = await fetchWithCsrf(`/api/automations/rules/${id}`, { method: "DELETE" })
  if (!res.ok) throw new Error("Automation qoida o‘chirilmadi")
}

export async function runAutomationDryTest(id: string): Promise<AutomationRunApi> {
  const res = await fetchWithCsrf(`/api/automations/rules/${id}/test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entityType: "deal", inputJson: { dryRun: true } }),
  })
  if (!res.ok) throw new Error("Test rejimini ishga tushirib bo‘lmadi")
  return (await res.json()) as AutomationRunApi
}
