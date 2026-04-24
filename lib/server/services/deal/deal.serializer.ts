import * as repository from "./deal.repository"

export async function serializeDeal(workspaceId: string, dealId: string) {
  return repository.findSerializedDeal(workspaceId, dealId)
}

export async function serializeDealWithoutCustomFields(workspaceId: string, dealId: string) {
  return repository.findSerializedDealWithoutCustomFields(workspaceId, dealId)
}
