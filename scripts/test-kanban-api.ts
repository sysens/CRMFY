import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

interface KanbanPipelineStageRow {
  id: string
  name: string
  color: string
  order: number
  stageType: string
}

interface KanbanPipelineRow {
  id: string
  name: string
  stages: KanbanPipelineStageRow[]
}

interface KanbanDealRow {
  id: string
  title: string
  valueCents: number
  currency: string
  stageId: string
  createdAt: Date
}

async function main() {
  console.log('🔍 Testing Kanban API data...\n')

  // Get pipeline
  const pipeline = (await prisma.pipeline.findFirst({
    include: {
      stages: {
        orderBy: { order: 'asc' }
      }
    }
  })) as KanbanPipelineRow | null

  if (!pipeline) {
    console.log('❌ No pipeline found!')
    return
  }

  console.log(`Pipeline: "${pipeline.name}" (${pipeline.id})`)
  console.log(`Stages: ${pipeline.stages.length}\n`)

  // Get deals
  const deals = (await prisma.deal.findMany({
    where: {
      pipelineId: pipeline.id
    },
    include: {
      stage: true
    }
  })) as KanbanDealRow[]

  console.log(`Total deals: ${deals.length}\n`)

  // Simulate API response
  const apiResponse = {
    stages: pipeline.stages.map((stage: KanbanPipelineStageRow) => ({
      id: stage.id,
      name: stage.name,
      color: stage.color,
      order: stage.order,
      stageType: stage.stageType
    })),
    deals: deals.map((deal: KanbanDealRow) => ({
      id: deal.id,
      title: deal.title,
      valueCents: deal.valueCents,
      currency: deal.currency,
      stageId: deal.stageId,
      createdAt: deal.createdAt,
      tags: [],
      overdueTaskCount: 0
    }))
  }

  console.log('📊 API Response (simulated):')
  console.log(JSON.stringify(apiResponse, null, 2))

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
