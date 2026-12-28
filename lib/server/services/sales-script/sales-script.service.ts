import * as repository from "./sales-script.repository"
import type { SalesScriptCreateInput, SalesScriptListFilters, SalesScriptUpdateInput } from "./sales-script.types"

class SalesScriptService {
  list(filters: SalesScriptListFilters) {
    return repository.findSalesScripts(filters)
  }

  getById(workspaceId: string, id: string) {
    return repository.findSalesScriptById(workspaceId, id)
  }

  create(input: SalesScriptCreateInput) {
    return repository.createSalesScript(input)
  }

  async update(workspaceId: string, id: string, input: SalesScriptUpdateInput) {
    const updated = await repository.updateSalesScript(workspaceId, id, input)
    if (!updated) {
      throw new Error("Sales script not found")
    }
    return updated
  }

  /** Workspace bilan cheklangan o'chirish; topilmasa false qaytaradi. */
  async delete(workspaceId: string, id: string): Promise<boolean> {
    const deletedCount = await repository.deleteSalesScript(workspaceId, id)
    return deletedCount > 0
  }
}

export const salesScriptService = new SalesScriptService()
