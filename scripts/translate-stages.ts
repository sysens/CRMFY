import { PrismaClient } from '@prisma/client'
import { createPgAdapter } from '../lib/server/db/adapter'

const prisma = new PrismaClient({ adapter: createPgAdapter(process.env.DATABASE_URL) })

// English to Uzbek translation map
const stageTranslations: Record<string, string> = {
  'New': 'Yangi',
  'Contacted': 'Aloqa qilindi',
  'Qualified': 'Malakali',
  'Proposal': 'Taklif',
  'Won': 'Yopildi (Muvaffaqiyatli)',
  'Lost': 'Yopildi (Rad etildi)',
  'Negotiation': 'Muzokara',
  'Contract Sent': 'Shartnoma yuborildi',
  'Closed Won': 'Yopildi (Muvaffaqiyatli)',
  'Closed Lost': 'Yopildi (Rad etildi)',
}

async function main() {
  console.log('🔄 Translating stage names to Uzbek...\n')

  const stages = await prisma.stage.findMany()

  console.log(`Found ${stages.length} stages\n`)

  let translatedCount = 0

  for (const stage of stages) {
    const uzbekName = stageTranslations[stage.name]
    
    if (uzbekName && uzbekName !== stage.name) {
      console.log(`Translating: "${stage.name}" → "${uzbekName}"`)
      
      await prisma.stage.update({
        where: { id: stage.id },
        data: { name: uzbekName }
      })
      
      translatedCount++
    } else if (!uzbekName) {
      console.log(`⚠️  No translation found for: "${stage.name}" (keeping as is)`)
    } else {
      console.log(`✓ Already translated: "${stage.name}"`)
    }
  }

  console.log(`\n✅ Translated ${translatedCount} stage(s)`)
}

main()
  .catch((e) => {
    console.error('❌ Error:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
