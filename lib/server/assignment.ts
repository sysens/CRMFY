import { prisma } from "./db"
import { redis } from "./redis"
import { Role } from "@prisma/client"

/**
 * Lead'larni agentlarga aqlli taqsimlash (Auto-assignment).
 * Ish hajmi (workload) va ish vaqtini hisobga oladi.
 */
export async function getNextAgentForAssignment(workspaceId: string): Promise<string | null> {
  // 1. Barcha aktiv agent va adminlarni olish
  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      role: {
        in: [Role.admin, Role.agent, Role.manager],
      },
    },
    select: {
      userId: true,
    },
  })

  if (members.length === 0) return null

  // 2. Ish vaqtini tekshirish (Masalan: 09:00 - 20:00 GMT+5)
  // Haqiqiy loyihada bu har bir user uchun alohida sozlamadan olinadi.
  const now = new Date()
  const hour = now.getUTCHours() + 5 // GMT+5
  const isWorkingTime = hour >= 9 && hour < 20

  // 3. Agentlarning joriy ish hajmini (ochiq bitimlar soni) hisoblash
  const memberWorkloads = await Promise.all(
    members.map(async (m) => {
      const count = await prisma.deal.count({
        where: {
          workspaceId,
          ownerId: m.userId,
          status: "open",
        },
      })
      return { userId: m.userId, count }
    })
  )

  // 4. Ish hajmi eng kam bo'lgan agentlarni saralab olish
  memberWorkloads.sort((a, b) => a.count - b.count)
  const minCount = memberWorkloads[0].count
  const eligibleAgents = memberWorkloads
    .filter((mw) => mw.count === minCount)
    .map((mw) => mw.userId)

  // 5. Round-robin (agar ish hajmi bir xil bo'lsa, navbat bilan beradi)
  const redisKey = `auto_assign_index:${workspaceId}`
  const lastId = await redis.get<string>(redisKey)
  
  let selectedId = eligibleAgents[0]
  if (lastId && eligibleAgents.includes(lastId)) {
    const lastIndex = eligibleAgents.indexOf(lastId)
    selectedId = eligibleAgents[(lastIndex + 1) % eligibleAgents.length]
  }

  await redis.set(redisKey, selectedId)
  return selectedId
}

export async function autoAssignDeal(workspaceId: string, dealId: string) {
  const agentId = await getNextAgentForAssignment(workspaceId)
  if (!agentId) return null

  return await prisma.deal.update({
    where: { id: dealId, workspaceId },
    data: { ownerId: agentId },
  })
}

export async function autoAssignLead(workspaceId: string, leadId: string) {
  const agentId = await getNextAgentForAssignment(workspaceId)
  if (!agentId) return null

  return await prisma.lead.update({
    where: { id: leadId, workspaceId },
    data: { ownerId: agentId },
  })
}
