import { prisma } from "../db"
import { logger } from "../logger"
import type { DealContext } from "./types"

export function buildDealContext(deal: {
  id: string
  workspaceId: string
  stageId: string
  pipelineId: string
  contactId: string | null
  ownerId: string | null
  tags: string[] | null
  stageChangedAt?: Date | null
  deletedAt?: Date | null
  status?: string | null
  closedAt?: Date | null
}): DealContext {
  return {
    id: deal.id,
    workspaceId: deal.workspaceId,
    stageId: deal.stageId,
    pipelineId: deal.pipelineId,
    contactId: deal.contactId,
    ownerId: deal.ownerId,
    tags: deal.tags ?? [],
    stageChangedAt: deal.stageChangedAt ?? null,
    deletedAt: deal.deletedAt ?? null,
    status: deal.status ?? null,
    closedAt: deal.closedAt ?? null,
  }
}

/** Oldingi robot bitimni o'zgartirgan bo'lishi mumkin. O'qib bo'lmasa eski nusxa qoladi: xato butun qoidani qaytadan ishlatmasin. */
export async function reloadDealContext(deal: DealContext): Promise<DealContext> {
  try {
    const row = await prisma.deal.findFirst({ where: { id: deal.id, workspaceId: deal.workspaceId } })
    return row ? buildDealContext(row) : deal
  } catch (error) {
    logger.warn({ err: error, dealId: deal.id }, "[automation] deal context reload failed")
    return deal
  }
}
