import { PrismaClient, StageType } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  console.log('Creating default pipelines for workspaces...')

  // Get all workspaces
  const workspaces = await prisma.workspace.findMany({
    include: {
      pipelines: true
    }
  })

  console.log(`Found ${workspaces.length} workspaces`)

  for (const workspace of workspaces) {
    // Skip if workspace already has pipelines
    if (workspace.pipelines.length > 0) {
      console.log(`Workspace "${workspace.name}" already has ${workspace.pipelines.length} pipeline(s), skipping...`)
      continue
    }

    console.log(`Creating default pipeline for workspace "${workspace.name}"...`)

    // Create default pipeline with stages
    const pipeline = await prisma.pipeline.create({
      data: {
        name: "Sotuv voronkasi",
        workspaceId: workspace.id,
        stages: {
          create: [
            { name: "Yangi", color: "#3B82F6", order: 0, stageType: StageType.normal, workspaceId: workspace.id },
            { name: "Aloqa qilindi", color: "#8B5CF6", order: 1, stageType: StageType.normal, workspaceId: workspace.id },
            { name: "Taklif yuborildi", color: "#EC4899", order: 2, stageType: StageType.normal, workspaceId: workspace.id },
            { name: "Muzokara", color: "#F59E0B", order: 3, stageType: StageType.normal, workspaceId: workspace.id },
            { name: "Yopildi (Muvaffaqiyatli)", color: "#10B981", order: 4, stageType: StageType.won, workspaceId: workspace.id },
            { name: "Yopildi (Rad etildi)", color: "#EF4444", order: 5, stageType: StageType.lost, workspaceId: workspace.id },
          ]
        }
      },
      include: {
        stages: true
      }
    })

    console.log(`✓ Created pipeline "${pipeline.name}" with ${pipeline.stages.length} stages`)
  }

  console.log('\nDone!')
}

main()
  .catch((e) => {
    console.error('Error:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
