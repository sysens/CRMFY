import type { DealContext } from "./types"

const tokenReaders: Record<string, (deal: DealContext) => string> = {
  id: (deal) => deal.id,
  dealId: (deal) => deal.id,
  stageId: (deal) => deal.stageId,
  pipelineId: (deal) => deal.pipelineId,
  ownerId: (deal) => deal.ownerId ?? "",
  contactId: (deal) => deal.contactId ?? "",
}

export function renderAutomationTemplate(template: string, deal: DealContext): string {
  return template.replace(/\{\{\s*deal\.([a-zA-Z0-9_]+)\s*\}\}/g, (_token, key: string) => {
    const reader = tokenReaders[key]
    return reader ? reader(deal) : ""
  })
}
