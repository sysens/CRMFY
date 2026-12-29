/**
 * Avtomatlashtirish zanjiri (rekursiya) himoyasi.
 *
 * Muammo: "outgoing_email_sent → send_email" yoki "S1 → S2 / S2 → S1" robotlari
 * bir-birini cheksiz ishga tushirishi mumkin edi.
 *
 * Yechim (ikki qatlam):
 *  1. Chuqurlik: robot ishlayotganda chiqarilgan har bir event payload'iga
 *     `automationDepth` (+1) va `originRuleId` qo'shiladi (AsyncLocalStorage orqali —
 *     har bir emitEvent chaqiruvini qo'lda o'zgartirish shart emas). Runner
 *     depth >= AUTOMATION_MAX_DEPTH bo'lgan eventlarni tashlab yuboradi.
 *  2. Qisqa muddatli qulf: bir xil (qoida, entity) juftligi zanjir ichida
 *     AUTOMATION_RULE_GUARD_TTL_SECONDS ichida qayta ishga tushmaydi.
 *
 * Bu modul bog'liqliklarsiz (pure) — events.ts ham shu yerdan import qiladi.
 */
import { AsyncLocalStorage } from "node:async_hooks"

export const AUTOMATION_MAX_DEPTH = 3
export const AUTOMATION_RULE_GUARD_TTL_SECONDS = 30

export interface AutomationChainPayload {
  automationDepth?: number
  originRuleId?: string
}

export interface AutomationChainState {
  /** Shu kontekstda chiqariladigan eventlarga yoziladigan chuqurlik */
  depth: number
  originRuleId: string
}

const chainStorage = new AsyncLocalStorage<AutomationChainState>()

export function readAutomationDepth(payload: Record<string, unknown> | null | undefined): number {
  const raw = payload?.automationDepth
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0
}

export function readOriginRuleId(payload: Record<string, unknown> | null | undefined): string | null {
  const raw = payload?.originRuleId
  return typeof raw === "string" && raw.length > 0 ? raw : null
}

export function isAutomationDepthExceeded(payload: Record<string, unknown> | null | undefined): boolean {
  return readAutomationDepth(payload) >= AUTOMATION_MAX_DEPTH
}

/**
 * Robot amallarini zanjir kontekstida bajaradi: ichkarida chiqarilgan eventlar
 * `automationDepth = triggerDepth + 1` va `originRuleId` bilan belgilanadi.
 */
export function runInAutomationChain<T>(
  input: { triggerPayload?: Record<string, unknown> | null; ruleId: string },
  fn: () => Promise<T>
): Promise<T> {
  const parent = chainStorage.getStore()
  // Ichma-ich chaqiruvda (robot ichidan boshqa robot) ota zanjir chuqurligi ham hisobga olinadi.
  const triggerDepth = Math.max(readAutomationDepth(input.triggerPayload), parent?.depth ?? 0)
  const state: AutomationChainState = {
    depth: triggerDepth + 1,
    originRuleId: readOriginRuleId(input.triggerPayload) ?? parent?.originRuleId ?? input.ruleId,
  }
  return chainStorage.run(state, fn)
}

export function getActiveAutomationChain(): AutomationChainState | undefined {
  return chainStorage.getStore()
}

/**
 * Event payload'iga faol zanjir metama'lumotini qo'shadi (agar mavjud bo'lsa).
 * Payload'da allaqachon kattaroq depth bo'lsa, u saqlanadi.
 */
export function applyAutomationChain(
  payload: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  const chain = chainStorage.getStore()
  if (!chain) return payload
  const existingDepth = readAutomationDepth(payload)
  return {
    ...(payload ?? {}),
    automationDepth: Math.max(existingDepth, chain.depth),
    originRuleId: readOriginRuleId(payload) ?? chain.originRuleId,
  }
}

export function buildRuleEntityGuardKey(ruleId: string, entityId: string): string {
  return `automation:rule-guard:${ruleId}:${entityId}`
}
