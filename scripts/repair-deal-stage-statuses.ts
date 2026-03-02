import { PrismaClient } from "@prisma/client"

import { getEffectiveDealStatus, getEffectiveStageType } from "../lib/server/services/deal/stage-status"

const prisma = new PrismaClient()

async function main() {
  const stages = await prisma.stage.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      name: true,
      stageType: true,
      workspaceId: true,
    },
  })

  let updatedStages = 0

  for (const stage of stages) {
    const effectiveStageType = getEffectiveStageType(stage.stageType, stage.name)
    if (effectiveStageType !== stage.stageType) {
      await prisma.stage.update({
        where: { id: stage.id },
        data: { stageType: effectiveStageType },
      })
      updatedStages += 1
    }
  }

  const deals = await prisma.deal.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      status: true,
      closedAt: true,
      stageChangedAt: true,
      updatedAt: true,
      stage: {
        select: {
          name: true,
          stageType: true,
        },
      },
    },
  })

  let updatedDeals = 0

  for (const deal of deals) {
    const effectiveStatus = getEffectiveDealStatus(deal.stage?.stageType ?? null, deal.stage?.name ?? null)
    const shouldBeClosed = effectiveStatus === "won" || effectiveStatus === "lost"
    const nextClosedAt = shouldBeClosed
      ? (deal.closedAt ?? deal.stageChangedAt ?? deal.updatedAt)
      : null

    if (deal.status !== effectiveStatus || String(deal.closedAt) !== String(nextClosedAt)) {
      await prisma.deal.update({
        where: { id: deal.id },
        data: {
          status: effectiveStatus,
          closedAt: nextClosedAt,
        },
      })
      updatedDeals += 1
    }
  }

  console.log(`Stages updated: ${updatedStages}`)
  console.log(`Deals updated: ${updatedDeals}`)
}

main()
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
