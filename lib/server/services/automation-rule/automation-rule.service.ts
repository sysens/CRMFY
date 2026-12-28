import type { AuthContext } from "@/lib/server/auth"
import type { JsonObject } from "@/lib/shared/json"
import {
  ensureDefaultLeadStageForPipeline,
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

interface ResolvedAutomationScope {
  pipelineId: string | null
  stageId: string | null
}

function ensureStageMatchesPipeline(stagePipelineId: string, pipelineId: string | null | undefined): void {
  if (pipelineId && stagePipelineId !== pipelineId) {
    throw new Error("Stage does not belong to pipeline")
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
    return repository.createAutomationRule({
      ...input,
      pipelineId: scope.pipelineId,
      stageId: scope.stageId,
    })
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
        stageId: input.stageId !== undefined ? input.stageId : existing.stageId,
        triggerType: input.triggerType ?? existing.triggerType,
        triggerConfigJson: input.triggerConfigJson ?? existingTriggerConfig,
        actions: input.actions ?? existing.actions.map((action) => ({ type: action.type })),
      })
      await assertAutomationReferencesBelongToWorkspace({
        workspaceId,
        triggerConfigJson: input.triggerConfigJson ?? null,
        actions: input.actions,
      })
    }

    const scope = await this.validateScope(
      auth,
      workspaceId,
      input.pipelineId !== undefined ? input.pipelineId : existing.pipelineId,
      input.stageId !== undefined ? input.stageId : existing.stageId
    )

    const isExistingDefaultStage = existing.stageId ? isDefaultLeadStageId(existing.stageId) : false
    const shouldApplyResolvedStage =
      input.stageId !== undefined || (input.pipelineId !== undefined && isExistingDefaultStage)

    const updateInput: AutomationRuleUpdateInput = {
      ...input,
      ...(input.pipelineId !== undefined ? { pipelineId: scope.pipelineId } : {}),
      ...(shouldApplyResolvedStage ? { stageId: scope.stageId } : {}),
    }

    return repository.updateAutomationRule(workspaceId, id, updateInput)
  }

  async delete(workspaceId: string, id: string) {
    return repository.deleteAutomationRule(workspaceId, id)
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
          throw new Error("Pipeline is required for default lead stage")
        }

        resolvedStageId = await ensureDefaultLeadStageForPipeline({
          workspaceId,
          pipelineId: resolvedPipelineId,
          stageId,
          creatorId: auth.user.id,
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
