import { PrismaClient } from "@prisma/client"

import { createPgAdapter } from "../lib/server/db/adapter"

type Counts = {
  workspaces: number
  users: number
  members: number
  contacts: number
  leads: number
  deals: number
  conversations: number
  messages: number
  tasks: number
  channelAccounts: number
}

function getRequiredEnv(name: string, fallbackName?: string): string {
  const fallback = fallbackName ? process.env[fallbackName] : undefined
  const value = process.env[name] || fallback
  if (!value) {
    const message = fallbackName
      ? `${name} (yoki ${fallbackName}) env topilmadi`
      : `${name} env topilmadi`
    throw new Error(message)
  }
  return value
}

async function readCounts(databaseUrl: string): Promise<Counts> {
  const prisma = new PrismaClient({ adapter: createPgAdapter(databaseUrl) })

  try {
    const [
      workspaces,
      users,
      members,
      contacts,
      leads,
      deals,
      conversations,
      messages,
      tasks,
      channelAccounts,
    ] = await Promise.all([
      prisma.workspace.count(),
      prisma.user.count(),
      prisma.workspaceMember.count(),
      prisma.contact.count(),
      prisma.lead.count(),
      prisma.deal.count(),
      prisma.conversation.count(),
      prisma.message.count(),
      prisma.task.count(),
      prisma.channelAccount.count(),
    ])

    return {
      workspaces,
      users,
      members,
      contacts,
      leads,
      deals,
      conversations,
      messages,
      tasks,
      channelAccounts,
    }
  } finally {
    await prisma.$disconnect()
  }
}

function printCounts(title: string, counts: Counts): void {
  console.log(`\n${title}`)
  console.log("-".repeat(title.length))
  for (const [key, value] of Object.entries(counts)) {
    console.log(`${key}: ${value}`)
  }
}

function compareCounts(source: Counts, target: Counts): number {
  let diffCount = 0
  console.log("\nDiff")
  console.log("----")
  for (const key of Object.keys(source) as Array<keyof Counts>) {
    const left = source[key]
    const right = target[key]
    if (left !== right) {
      diffCount += 1
      console.log(`${key}: source=${left}, target=${right}`)
    }
  }
  return diffCount
}

async function main(): Promise<void> {
  const sourceUrl = getRequiredEnv("NEON_DIRECT_URL", "SOURCE_DATABASE_URL")
  const targetUrl = getRequiredEnv("SUPABASE_DIRECT_URL", "TARGET_DATABASE_URL")

  console.log("Neon va Supabase row-count tekshiruvi boshlandi...")

  const [sourceCounts, targetCounts] = await Promise.all([
    readCounts(sourceUrl),
    readCounts(targetUrl),
  ])

  printCounts("Source (Neon)", sourceCounts)
  printCounts("Target (Supabase)", targetCounts)

  const diffCount = compareCounts(sourceCounts, targetCounts)
  if (diffCount > 0) {
    throw new Error(`Mos kelmagan countlar soni: ${diffCount}`)
  }

  console.log("\nSuccess: asosiy jadvallar countlari to'liq mos.")
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error("\nXatolik:", message)
  process.exit(1)
})
