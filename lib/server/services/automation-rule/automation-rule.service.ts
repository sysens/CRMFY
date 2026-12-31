import type { AuthContext } from "@/lib/server/auth"
import { scheduleRuleForWaitingDeals } from "@/lib/server/automations/timers"
import { logger } from "@/lib/server/logger"
import type { JsonObject } from "@/lib/shared/json"
import {
  ensureDefaultLeadStageForPipeline,
  getLeadStageErrorMessage,
  isDefaultLeadStageId,
} from "@/lib/server/lead-stages"
import { ensurePipelineScope, ensureStageScope } from "@/lib/server/pipeline-scope"
import * as repository from "./automation-rule.repository"
import {
  assertAutomationReferencesBelongToWorkspace,
  assertAutomationRuleCapacity,
  assertAutomationRuleShape,
} from "./automation-rule.validation"
import type {
  AutomationRuleCreateInput,
  AutomationRuleListFilters,
  AutomationRuleUpdateInput,
} from "./automation-rule.types"

type AutomationRuleRow = Awaited<ReturnType<typeof repository.createAutomationRule>>

interface ResolvedAutomationScope {
  pipelineId: string | null
  stageId: string | null
}

function ensureStageMatchesPipeline(stagePipelineId: string, pipelineId: string | null | undefined): void {
  if (pipelineId && stagePipelineId !== pipelineId) {
    throw new Error("Bosqich tanlangan voronkaga tegishli emas")
  }
}

export class AutomationRuleService {
  async list(filters: AutomationRuleListFilters) {
    return repository.listAutomationRules(filters)
  }

  async getById(workspaceId: string, id: string) {
    return repository.findAutomationRuleById(workspaceId, id)
  }

  async create(auth: AuthContext, input: AutomationRuleCreateInput) {
    await assertAutomationRuleCapacity(input.workspaceId)
    await assertAutomationRuleShape({
      workspaceId: input.workspaceId,
      kind: input.kind ?? "rule",
      pipelineId: input.pipelineId ?? null,
      stageId: input.stageId ?? null,
      triggerType: input.triggerType,
      triggerConfigJson: input.triggerConfigJson,
      actions: input.actions,
    })
    await assertAutomationReferencesBelongToWorkspace({
      workspaceId: input.workspaceId,
      triggerConfigJson: input.triggerConfigJson,
      actions: input.actions,
    })
    const scope = await this.validateScope(auth, input.workspaceId, input.pipelineId ?? null, input.stageId ?? null)
    const rule = await repository.createAutomationRule({
      ...input,
      pipelineId: scope.pipelineId,
      stageId: scope.stageId,
    })
    await this.startTimersForWaitingDeals(null, rule)
    return rule
  }

  async update(auth: AuthContext, workspaceId: string, id: string, input: AutomationRuleUpdateInput) {
    const existing = await repository.findAutomationRuleById(workspaceId, id)
    if (!existing) {
      return null
    }

    // Tuzilma tekshiruvi faqat trigger/amallar o'zgarganda (masalan, faqat yoqish/o'chirish
    // eski qoidani bloklamasligi uchun). ID tekshiruvi — faqat yangi kelgan konfiguratsiya uchun.
    if (input.triggerType !== undefined || input.triggerConfigJson !== undefined || input.actions !== undefined) {
      const existingTriggerConfig =
        existing.triggerConfigJson && typeof existing.triggerConfigJson === "object" && !Array.isArray(existing.triggerConfigJson)
          ? (existing.triggerConfigJson as JsonObject)
          : {}
      await assertAutomationRuleShape({
        workspaceId,
        kind: input.kind ?? existing.kind,
        pipelineId: input.pipelineId !== undefined ? input.pipelineId : existing.pipelineId,
        stageId: input.stageId !== undefined ? input.stageId : existing.stageId,
        triggerType: input.triggerType ?? existing.triggerType,
        triggerConfigJson: input.triggerConfigJson ?? existingTriggerConfig,
        existing: { triggerType: existing.triggerType, triggerConfigJson: existingTriggerConfig },
        actions: input.actions ?? existing.actions.map((action) => ({ type: action.type })),
      })
      await assertAutomationReferencesBelongToWorkspace({
        workspaceId,
        triggerConfigJson: input.triggerConfigJson ?? null,
        actions: input.actions,
      })
    }

    // Voronka/bosqich o'zgarmasa va qoida yoqilmayotgan bo'lsa, o'chirilgan bosqich to'siq bo'lmaydi:
    // aks holda bunday qoidani o'chirib qo'yib ham bo'lmasdi.
    const requiresLiveScope = input.pipelineId !== undefined || input.stageId !== undefined || input.enabled === true
    const scope: ResolvedAutomationScope = requiresLiveScope
      ? await this.validateScope(
          auth,
          workspaceId,
          input.pipelineId !== undefined ? input.pipelineId : existing.pipelineId,
          input.stageId !== undefined ? input.stageId : existing.stageId
        )
      : await this.assertScopeAccess(auth, workspaceId, existing.pipelineId, existing.stageId)

    const isExistingDefaultStage = existing.stageId ? isDefaultLeadStageId(existing.stageId) : false
    const shouldApplyResolvedStage =
      input.stageId !== undefined || (input.pipelineId !== undefined && isExistingDefaultStage)

    const updateInput: AutomationRuleUpdateInput = {
      ...input,
      ...(input.pipelineId !== undefined ? { pipelineId: scope.pipelineId } : {}),
      ...(shouldApplyResolvedStage ? { stageId: scope.stageId } : {}),
    }

    const rule = await repository.updateAutomationRule(workspaceId, id, updateInput)
    if (rule) await this.startTimersForWaitingDeals(existing, rule)
    return rule
  }

  async delete(workspaceId: string, id: string) {
    return repository.deleteAutomationRule(workspaceId, id)
  }

  /** Faqat vaqti yoki bosqichi o'zgargan (yoki endi yoqilgan) qoida uchun: qolganlarining taymeri navbatda turibdi */
  private async startTimersForWaitingDeals(before: AutomationRuleRow | null, rule: AutomationRuleRow): Promise<void> {
    if (!rule.enabled || rule.triggerType !== "time_based") return
    const isUnchanged =
      before?.enabled &&
      before.triggerType === rule.triggerType &&
      before.pipelineId === rule.pipelineId &&
      JSON.stringify(before.triggerConfigJson) === JSON.stringify(rule.triggerConfigJson)
    if (isUnchanged) return

    // Qoida saqlanib bo'lgan: navbat xatosi foydalanuvchiga "saqlanmadi" deb ko'rinmasin.
    await scheduleRuleForWaitingDeals(rule).catch((error: unknown) => {
      logger.error({ err: error, ruleId: rule.id }, "[automation] timers for waiting deals were not scheduled")
    })
  }

  /** Faqat bo'lim ruxsatini tekshiradi; o'chirilgan voronka yoki bosqich xato hisoblanmaydi */
  private async assertScopeAccess(
    auth: AuthContext,
    workspaceId: string,
    pipelineId: string | null,
    stageId: string | null
  ): Promise<ResolvedAutomationScope> {
    const results = [
      pipelineId ? await ensurePipelineScope(auth, workspaceId, pipelineId) : null,
      stageId ? await ensureStageScope(auth, workspaceId, stageId) : null,
    ]
    for (const result of results) {
      if (result?.failure?.status === 403) {
        throw new Error(result.failure.error)
      }
    }
    return { pipelineId, stageId }
  }

  private async validateScope(
    auth: AuthContext,
    workspaceId: string,
    pipelineId: string | null,
    stageId: string | null
  ): Promise<ResolvedAutomationScope> {
    let resolvedPipelineId = pipelineId
    let resolvedStageId = stageId

    if (pipelineId) {
      const scopedPipeline = await ensurePipelineScope(auth, workspaceId, pipelineId)
      if (scopedPipeline.failure) {
        throw new Error(scopedPipeline.failure.error)
      }
      resolvedPipelineId = scopedPipeline.value.id
    }

    if (stageId) {
      if (isDefaultLeadStageId(stageId)) {
        if (!resolvedPipelineId) {
          throw new Error("Standart lid bosqichi uchun voronkani tanlang")
        }

        resolvedStageId = await ensureDefaultLeadStageForPipeline({
          workspaceId,
          pipelineId: resolvedPipelineId,
          stageId,
          creatorId: auth.user.id,
        }).catch((error: unknown) => {
          if (error instanceof Error && error.message.startsWith("lead_stage_")) {
            throw new Error(getLeadStageErrorMessage(error))
          }
          throw error
        })

        return { pipelineId: resolvedPipelineId, stageId: resolvedStageId }
      }

      const scopedStage = await ensureStageScope(auth, workspaceId, stageId)
      if (scopedStage.failure) {
        throw new Error(scopedStage.failure.error)
      }

      ensureStageMatchesPipeline(scopedStage.value.pipelineId, resolvedPipelineId)
      resolvedStageId = scopedStage.value.id
    }

    return { pipelineId: resolvedPipelineId, stageId: resolvedStageId }
  }
}

export const automationRuleService = new AutomationRuleService()
