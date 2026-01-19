import { prisma } from "./db"
import { Prisma, PrismaClient } from "@prisma/client"
import { logger } from "./logger"

type TrashableModel = 'contact' | 'deal' | 'task' | 'pipeline' | 'stage' | 'webform' | 'note' | 'lead'

const TRASHABLE_MODELS: TrashableModel[] = [
  'contact', 'deal', 'task', 'pipeline', 'stage', 'webform', 'note', 'lead'
]

export function isValidTrashType(type: string): type is TrashableModel {
  return TRASHABLE_MODELS.includes(type as TrashableModel)
}

type TransactionClient = Omit<PrismaClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>

export async function restoreTrashItems(
  tx: TransactionClient,
  type: TrashableModel,
  itemIds: string[],
  workspaceId: string
): Promise<{ count: number }> {
  switch (type) {
    case 'contact':
      return tx.contact.updateMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
        data: { deletedAt: null }
      })
    case 'deal':
      return tx.deal.updateMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
        data: { deletedAt: null }
      })
    case 'task':
      return tx.task.updateMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
        data: { deletedAt: null }
      })
    case 'pipeline':
      return tx.pipeline.updateMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
        data: { deletedAt: null }
      })
    case 'stage':
      return tx.stage.updateMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
        data: { deletedAt: null }
      })
    case 'webform':
      return tx.webform.updateMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
        data: { deletedAt: null }
      })
    case 'note':
      return tx.note.updateMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
        data: { deletedAt: null }
      })
    case 'lead':
      return tx.lead.updateMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } },
        data: { deletedAt: null }
      })
    default:
      throw new Error(`Invalid trash type: ${type}`)
  }
}

export async function permanentlyDeleteTrashItems(
  tx: TransactionClient,
  type: TrashableModel,
  itemIds: string[],
  workspaceId: string
): Promise<{ count: number }> {
  switch (type) {
    case 'contact':
      return tx.contact.deleteMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } }
      })
    case 'deal':
      return tx.deal.deleteMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } }
      })
    case 'task':
      return tx.task.deleteMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } }
      })
    case 'pipeline':
      return tx.pipeline.deleteMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } }
      })
    case 'stage':
      return tx.stage.deleteMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } }
      })
    case 'webform':
      return tx.webform.deleteMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } }
      })
    case 'note':
      return tx.note.deleteMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } }
      })
    case 'lead':
      return tx.lead.deleteMany({
        where: { id: { in: itemIds }, workspaceId, deletedAt: { not: null } }
      })
    default:
      throw new Error(`Invalid trash type: ${type}`)
  }
}

export async function purgeOldTrash() {
  const thirtyDaysAgo = new Date()
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

  let totalCount = 0

  for (const modelName of TRASHABLE_MODELS) {
    try {
      let result: { count: number }
      switch (modelName) {
        case 'contact':
          result = await prisma.contact.deleteMany({ where: { deletedAt: { lt: thirtyDaysAgo } } })
          break
        case 'deal':
          result = await prisma.deal.deleteMany({ where: { deletedAt: { lt: thirtyDaysAgo } } })
          break
        case 'task':
          result = await prisma.task.deleteMany({ where: { deletedAt: { lt: thirtyDaysAgo } } })
          break
        case 'pipeline':
          result = await prisma.pipeline.deleteMany({ where: { deletedAt: { lt: thirtyDaysAgo } } })
          break
        case 'stage':
          result = await prisma.stage.deleteMany({ where: { deletedAt: { lt: thirtyDaysAgo } } })
          break
        case 'webform':
          result = await prisma.webform.deleteMany({ where: { deletedAt: { lt: thirtyDaysAgo } } })
          break
        case 'note':
          result = await prisma.note.deleteMany({ where: { deletedAt: { lt: thirtyDaysAgo } } })
          break
        case 'lead':
          result = await prisma.lead.deleteMany({ where: { deletedAt: { lt: thirtyDaysAgo } } })
          break
        default:
          continue
      }
      totalCount += result.count
    } catch (err) {
      logger.error({ err, model: modelName }, `Failed to purge trash for ${modelName}`)
    }
  }

  return totalCount
}
