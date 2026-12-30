import { PrismaClient } from '@prisma/client'
import { createPgAdapter } from '../lib/server/db/adapter'

const prisma = new PrismaClient({ adapter: createPgAdapter(process.env.DATABASE_URL) })

async function main() {
  console.log('Renaming "SALES PIPELINE" to "Sotuv voronkasi"...')

  // Find all pipelines with English names
  const pipelines = await prisma.pipeline.findMany({
    where: {
      OR: [
        { name: { contains: 'SALES PIPELINE', mode: 'insensitive' } },
        { name: { contains: 'Sales Pipeline', mode: 'insensitive' } },
        { name: { equals: 'Default Pipeline' } },
      ]
    }
  })

  console.log(`Found ${pipelines.length} pipeline(s) to rename`)

  for (const pipeline of pipelines) {
    console.log(`Renaming "${pipeline.name}" to "Sotuv voronkasi"...`)
    
    await prisma.pipeline.update({
      where: { id: pipeline.id },
      data: { name: "Sotuv voronkasi" }
    })

    console.log(`✓ Renamed pipeline ${pipeline.id}`)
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
