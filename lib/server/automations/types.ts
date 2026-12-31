import type { AppEvent } from "../events"
import type { JsonValue } from "@/lib/shared/json"
import type { AutomationTemplateVars } from "./templates"

export const DELAYED_AUTOMATION_QUEUE = "automation-delay-actions"

/** Robotlar ro'yxatda ko'ringan tartibda ishlaydi: avval qo'shilgani avval, keyingisi uning natijasini ko'radi */
export const RULE_RUN_ORDER: Array<{ sortOrder: "asc" } | { createdAt: "asc" }> = [{ sortOrder: "asc" }, { createdAt: "asc" }]

export interface DealContext {
  id: string
  workspaceId: string
  stageId: string
  pipelineId: string
  contactId: string | null
  ownerId: string | null
  tags?: string[]
  /** Bosqichga kirgan vaqt — kechiktirilgan/time-based joblarni qayta kirishdan ajratish uchun */
  stageChangedAt?: Date | string | null
  deletedAt?: Date | string | null
  status?: string | null
  closedAt?: Date | string | null
  /** Shablon tokenlari uchun oldindan yuklangan qiymatlar (contact.name, owner.name ...) */
  templateVars?: AutomationTemplateVars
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

export interface DealEventContext {
  workspaceId: string
  dealId: string
  event: AppEvent
}

export interface MessageReceivedContext {
  workspaceId: string
  conversationId: string
  event: AppEvent
}

export interface TaskStatusChangedContext {
  workspaceId: string
  taskId: string
  event: AppEvent
}

export interface TimeBasedContext {
  workspaceId: string
  dealId: string
  stageId: string
  event: AppEvent
}

export interface DelayedResumeContext {
  workspaceId: string
  dealId: string
  stageId: string
  event: AppEvent
  /** Kutishdan oldin robotni ishga tushirgan suhbat */
  conversationId?: string
}

export type AutomationContext =
  | { ctx: StageEntryContext; rule: AutomationRuleRecord; deal: DealContext }
  | { ctx: LeadCreatedContext; rule: AutomationRuleRecord; deal: DealContext }
  | { ctx: DealEventContext; rule: AutomationRuleRecord; deal: DealContext }
  | { ctx: MessageReceivedContext; rule: AutomationRuleRecord; deal: DealContext }
  | { ctx: TaskStatusChangedContext; rule: AutomationRuleRecord; deal: DealContext }
  | { ctx: TimeBasedContext; rule: AutomationRuleRecord; deal: DealContext }
  | { ctx: DelayedResumeContext; rule: AutomationRuleRecord; deal: DealContext }

export interface AutomationRuleRecord {
  id: string
  workspaceId: string
  pipelineId: string | null
  stageId: string | null
  triggerType: string
  triggerConfigJson: JsonValue
  kind: string
  conditionJson: JsonValue | null
  runTimingJson: JsonValue | null
  enabled: boolean
}

export interface StageTimerJob {
  kind?: undefined
  workspaceId: string
  dealId: string
  ruleId: string
  stageId: string
  afterMinutes: number
  /**
   * Job rejalashtirilgandagi Deal.stageChangedAt (ISO).
   * Eski (maydonsiz) joblar navbatda qolgan bo'lishi mumkin — runtime'da tekshiriladi.
   */
  stageChangedAt?: string
  /** Rejalashtirgan eventning avtomatlashtirish zanjiri chuqurligi */
  automationDepth?: number
  [key: string]: string | number | undefined
}

export interface ChatTimeoutJob {
  kind: "chat_timeout"
  workspaceId: string
  ruleId: string
  conversationId: string
  /** Navbatga qo'yilgandagi Conversation.slaBreachAt (ISO): javob berilsa yoki yangi xabar kelsa o'zgaradi */
  slaBreachAt: string
  [key: string]: string
}

export type TimeBasedAutomationJob = StageTimerJob | ChatTimeoutJob

export interface DelayedAutomationJob {
  workspaceId: string
  dealId: string
  ruleId: string
  expectedStageId: string
  resumeFromIndex: number
  scheduledByActionId: string
  delayMinutes: number
  idempotencyKey: string
  /** Rejalashtirilgandagi Deal.stageChangedAt (ISO); eski joblarda bo'lmasligi mumkin */
  expectedStageChangedAt?: string
  /** Robotni ishga tushirgan suhbat (xabar/qo'ng'iroq/chat triggerlarida) */
  conversationId?: string
  /** Kechiktirilgan davom ettirish uchun zanjir metama'lumoti (rekursiya himoyasi) */
  automationDepth?: number
  originRuleId?: string
  [key: string]: string | number | undefined
}
