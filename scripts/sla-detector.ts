import { prisma } from "../lib/server/db"
import { emitEvent } from "../lib/server/events"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"

async function checkSLA() {
  console.log("[SLA] Checking deals for SLA violations...")
  
  const twoDaysAgo = new Date()
  twoDaysAgo.setDate(twoDaysAgo.getDate() - 2)

  const violatingDeals = await prisma.deal.findMany({
    where: {
      status: "open",
      stageChangedAt: { lt: twoDaysAgo },
      deletedAt: null,
    },
    include: {
      workspace: true,
      stage: true,
      owner: true,
    },
  })

  for (const deal of violatingDeals) {
    console.log(`[SLA] Deal ${deal.id} (${deal.title}) is stuck in ${deal.stage.name}`)
    
    await emitEvent({
      name: "sla.violation",
      workspaceId: deal.workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: deal.id,
      payload: {
        title: "SLA Violation",
        message: `Deal "${deal.title}" has been in "${deal.stage.name}" for more than 2 days.`,
        dealId: deal.id,
        stageName: deal.stage.name,
      },
    })
  }
}

checkSLA()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
