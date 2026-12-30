import { PrismaClient } from "@prisma/client"

import { createPgAdapter } from "../lib/server/db/adapter"
import { getEffectiveDealStatus, inferStageTypeFromName } from "../lib/server/services/deal/stage-status"

const prisma = new PrismaClient({ adapter: createPgAdapter(process.env.DATABASE_URL) })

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
    // Bir martalik backfill: stageType ustunidan oldin yaratilgan bosqichlarning turi faqat nomida.
    // Keyin qayta ishga tushirilsa, xodim "Faol" qilib qo'ygan shunday nomli bosqichni ham o'zgartiradi.
    const effectiveStageType = stage.stageType === "normal" ? inferStageTypeFromName(stage.name) : stage.stageType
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
      ? (deal.closedAt ?? deal.stageChangedAt ?? new Date())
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
