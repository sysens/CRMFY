import type { AutomationRule } from "@prisma/client"
import type { AppEvent } from "../events"

export interface DealContext {
  id: string
  workspaceId: string
  stageId: string
  pipelineId: string
  contactId: string | null
  ownerId: string | null
  tags?: string[]
}

export interface StageEntryContext {
  workspaceId: string
  dealId: string
  stageId: string
  event: AppEvent
}

export interface LeadCreatedContext {
  workspaceId: string
  dealId: string
  event: AppEvent
}

export interface MessageReceivedContext {
  workspaceId: string
  conversationId: string
  event: AppEvent
}

export interface TimeBasedContext {
  workspaceId: string
  dealId: string
  stageId: string
  event: AppEvent
}

export type AutomationContext =
  | { ctx: StageEntryContext; rule: AutomationRule; deal: DealContext }
  | { ctx: LeadCreatedContext; rule: AutomationRule; deal: DealContext }
  | { ctx: MessageReceivedContext; rule: AutomationRule; deal: DealContext }
  | { ctx: TimeBasedContext; rule: AutomationRule; deal: DealContext }

export interface TimeBasedAutomationJob {
  workspaceId: string
  dealId: string
  ruleId: string
  stageId: string
  afterMinutes: number
  [key: string]: string | number
}
