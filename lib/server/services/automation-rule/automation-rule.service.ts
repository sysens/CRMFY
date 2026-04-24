import type { AuthContext } from "@/lib/server/auth"
import { ensurePipelineScope, ensureStageScope } from "@/lib/server/pipeline-scope"
import * as repository from "./automation-rule.repository"
import type {
  AutomationRuleCreateInput,
  AutomationRuleListFilters,
  AutomationRuleUpdateInput,
} from "./automation-rule.types"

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
    await this.validateScope(auth, input.workspaceId, input.pipelineId ?? null, input.stageId ?? null)
    return repository.createAutomationRule(input)
  }

  async update(auth: AuthContext, workspaceId: string, id: string, input: AutomationRuleUpdateInput) {
    const existing = await repository.findAutomationRuleById(workspaceId, id)
    if (!existing) {
      return null
    }

    await this.validateScope(
      auth,
      workspaceId,
      input.pipelineId !== undefined ? input.pipelineId : existing.pipelineId,
      input.stageId !== undefined ? input.stageId : existing.stageId
    )

    return repository.updateAutomationRule(workspaceId, id, input)
  }

  async delete(workspaceId: string, id: string) {
    return repository.deleteAutomationRule(workspaceId, id)
  }

  private async validateScope(
    auth: AuthContext,
    workspaceId: string,
    pipelineId: string | null,
    stageId: string | null
  ): Promise<void> {
    if (pipelineId) {
      const scopedPipeline = await ensurePipelineScope(auth, workspaceId, pipelineId)
      if (scopedPipeline.failure) {
        throw new Error(scopedPipeline.failure.error)
      }
    }

    if (stageId) {
      const scopedStage = await ensureStageScope(auth, workspaceId, stageId)
      if (scopedStage.failure) {
        throw new Error(scopedStage.failure.error)
      }

      ensureStageMatchesPipeline(scopedStage.value.pipelineId, pipelineId)
    }
  }
}

export const automationRuleService = new AutomationRuleService()
