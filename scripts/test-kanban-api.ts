import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  console.log('🔍 Testing Kanban API data...\n')

  // Get pipeline
  const pipeline = await prisma.pipeline.findFirst({
    include: {
      stages: {
        orderBy: { order: 'asc' }
      }
    }
  })

  if (!pipeline) {
    console.log('❌ No pipeline found!')
    return
  }

  console.log(`Pipeline: "${pipeline.name}" (${pipeline.id})`)
  console.log(`Stages: ${pipeline.stages.length}\n`)

  // Get deals
  const deals = await prisma.deal.findMany({
    where: {
      pipelineId: pipeline.id
    },
    include: {
      stage: true
    }
  })

  console.log(`Total deals: ${deals.length}\n`)

  // Simulate API response
  const apiResponse = {
    stages: pipeline.stages.map(stage => ({
      id: stage.id,
      name: stage.name,
      color: stage.color,
      order: stage.order,
      stageType: stage.stageType
    })),
    deals: deals.map(deal => ({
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
