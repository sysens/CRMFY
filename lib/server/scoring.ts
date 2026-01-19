import { prisma } from "./db"

export interface LeadScoreFactors {
  source?: string
  hasEmail?: boolean
  hasPhone?: boolean
  customFields?: Record<string, unknown>
  utmSource?: string
  utmMedium?: string
}

export function calculateLeadPriority(factors: LeadScoreFactors): "low" | "medium" | "high" {
  let score = 0

  if (factors.hasEmail) score += 20
  if (factors.hasPhone) score += 20

  if (factors.source) {
    const sourceLower = factors.source.toLowerCase()
    if (sourceLower.includes("referral")) score += 30
    else if (sourceLower.includes("organic")) score += 20
    else if (sourceLower.includes("paid") || sourceLower.includes("ads")) score += 15
    else if (sourceLower.includes("social")) score += 10
  }

  if (factors.utmSource) {
    if (factors.utmSource.includes("google")) score += 10
    if (factors.utmMedium === "cpc") score += 5
  }

  if (factors.customFields) {
    const fields = factors.customFields
    if (fields.budget && Number(fields.budget) > 10000) score += 20
    if (fields.company) score += 10
    if (fields.jobTitle) score += 10
  }

  if (score >= 60) return "high"
  if (score >= 30) return "medium"
  return "low"
}

export async function scoreContact(contactId: string): Promise<number> {
  const contact = await prisma.contact.findUnique({
    where: { id: contactId },
  })

  if (!contact) return 0

  let score = 0

  if (contact.email) score += 20
  if (contact.phone) score += 20

  const dealCount = await prisma.deal.count({ where: { contactId } })
  score += Math.min(dealCount * 10, 30)

  const messageCount = await prisma.message.count({ 
    where: { conversation: { contactId } },
    take: 10 
  })
  score += Math.min(messageCount * 2, 20)

  return Math.min(score, 100)
}

export async function scoreDeal(dealId: string): Promise<number> {
  const deal = await prisma.deal.findUnique({
    where: { id: dealId },
    include: {
      stage: true,
      contact: true,
    },
  })

  if (!deal) return 0

  let score = 0

  if (deal.valueCents) {
    if (deal.valueCents > 5000000) score += 30
    else if (deal.valueCents > 1000000) score += 20
    else if (deal.valueCents > 100000) score += 10
  }

  if (deal.stage?.order) {
    score += Math.min(deal.stage.order * 10, 40)
  }

  if (deal.contact) {
    if (deal.contact.email) score += 10
    if (deal.contact.phone) score += 10
  }

  return Math.min(score, 100)
}
