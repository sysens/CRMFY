import type { AuthContext } from "@/lib/server/auth"
import {
  ensureDefaultLeadStageForPipeline,
  isDefaultLeadStageId,
} from "@/lib/server/lead-stages"
import { ensurePipelineScope, ensureStageScope } from "@/lib/server/pipeline-scope"
import * as repository from "./automation-rule.repository"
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
