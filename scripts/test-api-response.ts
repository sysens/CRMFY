// Test script to check what the kanban API actually returns
import { PrismaClient } from '@prisma/client'
import { createPgAdapter } from '../lib/server/db/adapter'

const prisma = new PrismaClient({ adapter: createPgAdapter(process.env.DATABASE_URL) })

interface TestStageRow {
  id: string
  name: string
  color: string
  order: number
  pipelineId: string
}

interface TestDealRow {
  id: string
  title: string
  valueCents: number
  currency: string
  stageId: string
  closedAt: Date | null
  createdAt: Date
  stageChangedAt: Date | null
  tags: string[]
  contact: {
    id: string
    name: string | null
    email: string | null
    phone: string | null
  } | null
  owner: {
    id: string
    name: string | null
    email: string
  } | null
  stage: {
    id: string
    name: string
    color: string
    pipelineId: string
  }
  _count: {
    tasks: number
  }
}

async function main() {
  console.log('🧪 Testing Kanban API Response Structure...\n')

  // Get workspace
  const workspace = await prisma.workspace.findFirst()
  if (!workspace) {
    console.log('❌ No workspace found')
    return
  }

  console.log(`✓ Workspace: ${workspace.name} (${workspace.id})\n`)

  // Get pipeline
  const pipeline = await prisma.pipeline.findFirst({
    where: { workspaceId: workspace.id }
  })

  if (!pipeline) {
    console.log('❌ No pipeline found')
    return
  }

  console.log(`✓ Pipeline: ${pipeline.name} (${pipeline.id})\n`)

  // Fetch stages (same as API does)
  const stages = (await prisma.stage.findMany({
    where: {
      pipeline: {
        workspaceId: workspace.id,
        deletedAt: null,
        id: pipeline.id
      },
    },
    select: {
      id: true,
      name: true,
      color: true,
      order: true,
      pipelineId: true,
    },
    orderBy: { order: "asc" },
  })) as TestStageRow[]

  console.log(`📊 STAGES (${stages.length} found):`)
  console.log('============================================================')
  stages.forEach((stage: TestStageRow, idx: number) => {
    console.log(`${idx + 1}. ${stage.name}`)
    console.log(`   ID: ${stage.id}`)
    console.log(`   Color: ${stage.color}`)
    console.log(`   Order: ${stage.order}`)
    console.log(`   Pipeline ID: ${stage.pipelineId}`)
  })

  // Fetch deals
  const deals = (await prisma.deal.findMany({
    where: {
      workspaceId: workspace.id,
      deletedAt: null,
      stage: { pipelineId: pipeline.id }
    },
    select: {
      id: true,
      title: true,
      valueCents: true,
      currency: true,
      stageId: true,
      closedAt: true,
      createdAt: true,
      stageChangedAt: true,
      tags: true,
      contact: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
        },
      },
      owner: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      stage: {
        select: {
          id: true,
          name: true,
          color: true,
          pipelineId: true,
        },
      },
      _count: {
        select: {
          tasks: { where: { isDone: false } },
        },
      },
    },
    orderBy: [
      { stageChangedAt: "desc" },
      { id: "desc" },
    ],
    take: 51,
  })) as TestDealRow[]

  console.log(`\n💰 DEALS (${deals.length} found):`)
  console.log('============================================================')
  deals.forEach((deal: TestDealRow, idx: number) => {
    console.log(`${idx + 1}. ${deal.title}`)
    console.log(`   ID: ${deal.id}`)
    console.log(`   Stage: ${deal.stage.name} (${deal.stageId})`)
    console.log(`   Value: $${(deal.valueCents / 100).toFixed(2)}`)
  })

  // Group deals by stage (same as API does)
  const dealsByStage = new Map<string, typeof deals>()
  
  for (const stage of stages) {
    dealsByStage.set(stage.id, [])
  }
  
  for (const deal of deals) {
    const stageDeals = dealsByStage.get(deal.stageId)
    if (stageDeals) {
      stageDeals.push(deal)
    }
  }

  // Create columns (same as API does)
  const columns = stages.map((stage: TestStageRow) => {
    return {
      ...stage,
      deals: dealsByStage.get(stage.id) || [],
      totalDeals: dealsByStage.get(stage.id)?.length || 0,
    }
  })

  console.log(`\n📋 COLUMNS (API Response Structure):`)
  console.log('============================================================')
  console.log(JSON.stringify({ columns }, null, 2))

  console.log('\n✅ Test complete!')
}

main()
  .catch((e) => {
    console.error('❌ Error:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
