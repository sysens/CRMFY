import { PrismaClient } from '@prisma/client'
import { createPgAdapter } from '../lib/server/db/adapter'

const prisma = new PrismaClient({ adapter: createPgAdapter(process.env.DATABASE_URL) })

interface PipelineStageRow {
  id: string
  name: string
  color: string
  order: number
  stageType: string
}

interface PipelineSummaryRow {
  id: string
  name: string
  workspaceId: string
  stages: PipelineStageRow[]
  _count: {
    deals: number
  }
}

interface DealSummaryRow {
  id: string
  title: string
  valueCents: number
  createdAt: Date
  stage: {
    name: string
    stageType: string
  }
  pipeline: {
    name: string
  }
}

interface WorkspaceSummaryRow {
  id: string
  name: string
  _count: {
    pipelines: number
    members: number
  }
}

async function main() {
  console.log('🔍 Checking database...\n')

  // 1. Check pipelines
  console.log('📊 PIPELINES:')
  console.log('=' .repeat(60))
  const pipelines = (await prisma.pipeline.findMany({
    include: {
      stages: {
        orderBy: { order: 'asc' }
      },
      _count: {
        select: { deals: true }
      }
    }
  })) as PipelineSummaryRow[]

  if (pipelines.length === 0) {
    console.log('❌ No pipelines found in database!')
  } else {
    pipelines.forEach((pipeline: PipelineSummaryRow, index: number) => {
      console.log(`\n${index + 1}. Pipeline: "${pipeline.name}" (ID: ${pipeline.id})`)
      console.log(`   Workspace ID: ${pipeline.workspaceId}`)
      console.log(`   Total Deals: ${pipeline._count.deals}`)
      console.log(`   Stages (${pipeline.stages.length}):`)
      
      pipeline.stages.forEach((stage: PipelineStageRow, stageIndex: number) => {
        console.log(`      ${stageIndex + 1}. ${stage.name} (${stage.stageType})`)
        console.log(`         - Color: ${stage.color}`)
        console.log(`         - Order: ${stage.order}`)
        console.log(`         - ID: ${stage.id}`)
      })
    })
  }

  // 2. Check deals
  console.log('\n\n💰 DEALS:')
  console.log('=' .repeat(60))
  const deals = (await prisma.deal.findMany({
    include: {
      stage: true,
      pipeline: true
    },
    orderBy: { createdAt: 'desc' },
    take: 10
  })) as DealSummaryRow[]

  if (deals.length === 0) {
    console.log('❌ No deals found in database!')
  } else {
    console.log(`Found ${deals.length} deals (showing last 10):\n`)
    
    let totalValue = 0
    deals.forEach((deal: DealSummaryRow, index: number) => {
      const valueInDollars = (deal.valueCents || 0) / 100
      totalValue += deal.valueCents || 0
      
      console.log(`${index + 1}. "${deal.title}"`)
      console.log(`   Value: $${valueInDollars.toFixed(2)} (${deal.valueCents} cents)`)
      console.log(`   Stage: ${deal.stage.name} (${deal.stage.stageType})`)
      console.log(`   Pipeline: ${deal.pipeline.name}`)
      console.log(`   Created: ${deal.createdAt.toISOString()}`)
      console.log(`   ID: ${deal.id}`)
      console.log('')
    })

    console.log(`Total value of shown deals: $${(totalValue / 100).toFixed(2)}`)
  }

  // 3. Check deals by stage type
  console.log('\n\n📈 DEALS BY STAGE TYPE:')
  console.log('=' .repeat(60))
  
  const dealsByStageType = await prisma.$queryRaw<Array<{
    stageType: string
    count: bigint
    totalValue: bigint | null
  }>>`
    SELECT 
      s."stageType",
      COUNT(d.id)::bigint as count,
      SUM(d."valueCents")::bigint as "totalValue"
    FROM "Deal" d
    JOIN "Stage" s ON d."stageId" = s.id
    GROUP BY s."stageType"
    ORDER BY s."stageType"
  `

  dealsByStageType.forEach((row) => {
    const count = Number(row.count)
    const totalValue = row.totalValue ? Number(row.totalValue) / 100 : 0
    console.log(`${row.stageType.toUpperCase()}: ${count} deals, Total: $${totalValue.toFixed(2)}`)
  })

  // 4. Check workspaces
  console.log('\n\n🏢 WORKSPACES:')
  console.log('=' .repeat(60))
  const workspaces = (await prisma.workspace.findMany({
    include: {
      _count: {
        select: {
          pipelines: true,
          members: true
        }
      }
    }
  })) as WorkspaceSummaryRow[]

  workspaces.forEach((workspace: WorkspaceSummaryRow, index: number) => {
    console.log(`${index + 1}. "${workspace.name}" (ID: ${workspace.id})`)
    console.log(`   Pipelines: ${workspace._count.pipelines}`)
    console.log(`   Members: ${workspace._count.members}`)
  })

  // 5. Summary
  console.log('\n\n📋 SUMMARY:')
  console.log('=' .repeat(60))
  const totalPipelines = await prisma.pipeline.count()
  const totalStages = await prisma.stage.count()
  const totalDeals = await prisma.deal.count()
  const totalWorkspaces = await prisma.workspace.count()

  console.log(`Total Workspaces: ${totalWorkspaces}`)
  console.log(`Total Pipelines: ${totalPipelines}`)
  console.log(`Total Stages: ${totalStages}`)
  console.log(`Total Deals: ${totalDeals}`)

  // Check if "SALES PIPELINE" exists
  const salesPipeline = await prisma.pipeline.findFirst({
    where: {
      OR: [
        { name: { contains: 'SALES', mode: 'insensitive' } },
        { name: { contains: 'Sales', mode: 'insensitive' } },
      ]
    }
  })

  if (salesPipeline) {
    console.log(`\n⚠️  Found pipeline with "SALES" in name: "${salesPipeline.name}"`)
    console.log(`   This should be renamed to "Sotuv voronkasi"`)
  }

  console.log('\n✅ Database check complete!')
}

main()
  .catch((e) => {
    console.error('❌ Error:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
