import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

async function main() {
  const workspace = await prisma.workspace.findFirst()
  if (!workspace) {
    console.error('No workspace found')
    return
  }

  const now = new Date()
  const startDate = new Date(now.getFullYear(), now.getMonth(), 1)
  const endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59)

  await prisma.salesTarget.create({
    data: {
      workspaceId: workspace.id,
      targetCents: 1000000, // $10,000
      period: 'monthly',
      startDate,
      endDate
    }
  })
  console.log('Test sales target created successfully')
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
