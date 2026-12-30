import type { Prisma } from "@prisma/client"

import type { AuthContext } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import {
  getDefaultLeadStages,
  getLeadStageCandidateIds,
  getWorkspaceLeadStageFilterIds,
  normalizeLeadStageId,
} from "@/lib/server/lead-stages"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { Provider } from "@/lib/shared/prisma-enums"
import { CUSTOMER_PROFILE_CALL_LIMIT } from "@/lib/types/customer-profile"

export type EntityType = "contact" | "lead" | "deal"

export interface EntityRef {
  entityType: EntityType
  entityId: string
  sourceLabel: string
}

/** Xodim profilda ko'ra oladigan bog'liq yozuvlar. Berilmasa — cheklovsiz (mijoz portali o'zi tozalaydi). */
export interface CustomerProfileAccess {
  deals: Prisma.DealWhereInput
  leads: Prisma.LeadWhereInput
  applications: Prisma.ApplicationWhereInput
  recordings: boolean
}

const NOTHING = { id: { in: [] as string[] } }

/** Bitim/lid/ariza ro'yxatlari bilan bir xil qoidalar; qo'ng'iroq yozuvi inbox kabi yozishma hisoblanadi. */
export async function resolveCustomerProfileAccess(auth: AuthContext, workspaceId: string): Promise<CustomerProfileAccess> {
  const userId = auth.user.id
  const [dealsView, dealsAll, leadsView, leadsAll, applications, recordings] = await Promise.all([
    hasResourceActionForAuth(auth, "deals", "view"),
    hasPermissionForAuth(auth, "deals:view_all"),
    hasResourceActionForAuth(auth, "leads", "view"),
    hasPermissionForAuth(auth, "leads:view_all"),
    hasResourceActionForAuth(auth, "applications", "view"),
    hasResourceActionForAuth(auth, "inbox", "view"),
  ])

  return {
    deals: !dealsView ? NOTHING : dealsAll ? {} : { ownerId: userId },
    leads: !leadsView
      ? NOTHING
      : leadsAll
        ? {}
        : {
            OR: [
              { ownerId: userId },
              { ownerId: null, status: { notIn: getWorkspaceLeadStageFilterIds(workspaceId, "UNASSIGNED") } },
            ],
          },
    applications: applications ? {} : NOTHING,
    recordings,
  }
}

export async function readCustomerProfileRecord(workspaceId: string, contactId: string, access?: CustomerProfileAccess) {
  // Ro'yxat va uning hisoblagichi bir xil shart bilan olinadi
  const where = {
    // Ko'rinmaydigan bitim yoki lidning hujjati ham ko'rinmaydi
    crmDocuments: access
      ? {
          AND: [
            { OR: [{ dealId: null }, { deal: access.deals }] },
            { OR: [{ leadId: null }, { lead: access.leads }] },
          ],
        }
      : undefined,
    leads: { deletedAt: null, ...access?.leads },
    deals: { deletedAt: null, ...access?.deals },
    applications: access?.applications,
  }

  return prisma.contact.findFirst({
    where: { id: contactId, workspaceId, deletedAt: null },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      avatarUrl: true,
      archivedAt: true,
      createdAt: true,
      owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
      leadSource: { select: { id: true, name: true } },
      serviceType: { select: { id: true, key: true, name: true } },
      university: { select: { id: true, name: true } },
      faculty: { select: { id: true, name: true } },
      program: { select: { id: true, name: true, degree: true } },
      identities: {
        select: { id: true, provider: true, externalId: true, username: true, phone: true, firstName: true, lastName: true },
      },
      crmDocuments: {
        where: where.crmDocuments,
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, title: true, status: true, fileName: true, fileUrl: true, publicUrl: true, createdAt: true, updatedAt: true },
      },
      calls: {
        orderBy: { startedAt: "desc" },
        take: CUSTOMER_PROFILE_CALL_LIMIT,
        select: {
          id: true,
          direction: true,
          status: true,
          callerNumber: true,
          calledNumber: true,
          externalNumber: true,
          extension: true,
          startedAt: true,
          answeredAt: true,
          endedAt: true,
          durationSeconds: true,
          conversationSeconds: true,
          recordingUrl: true,
          recordingUtelUrl: true,
          transferredFrom: true,
          transferredTo: true,
          transferType: true,
          owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
        },
      },
      leads: {
        where: where.leads,
        orderBy: { createdAt: "desc" },
        take: 25,
        select: {
          id: true,
          title: true,
          name: true,
          phone: true,
          email: true,
          status: true,
          createdAt: true,
          statusChangedAt: true,
          owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
          serviceType: { select: { id: true, key: true, name: true } },
          university: { select: { id: true, name: true } },
          faculty: { select: { id: true, name: true } },
          program: { select: { id: true, name: true, degree: true } },
        },
      },
      deals: {
        where: where.deals,
        orderBy: { createdAt: "desc" },
        take: 25,
        select: {
          id: true,
          title: true,
          status: true,
          valueCents: true,
          currency: true,
          createdAt: true,
          closedAt: true,
          stageChangedAt: true,
          owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
          pipeline: { select: { id: true, name: true } },
          stage: { select: { id: true, name: true, color: true, stageType: true } },
          serviceType: { select: { id: true, key: true, name: true } },
          university: { select: { id: true, name: true } },
          faculty: { select: { id: true, name: true } },
          program: { select: { id: true, name: true, degree: true } },
        },
      },
      applications: {
        where: where.applications,
        orderBy: { createdAt: "desc" },
        take: 25,
        select: {
          id: true,
          status: true,
          visaStatus: true,
          notes: true,
          createdAt: true,
          updatedAt: true,
          statusChangedAt: true,
          submittedAt: true,
          acceptedAt: true,
          university: { select: { id: true, name: true } },
          program: { select: { id: true, name: true, degree: true } },
          deal: { select: { id: true, title: true, stage: { select: { id: true, name: true } } } },
          _count: { select: { payments: true, deadlines: true } },
        },
      },
      _count: {
        select: {
          crmDocuments: { where: where.crmDocuments },
          calls: true,
          leads: { where: where.leads },
          deals: { where: where.deals },
          applications: { where: where.applications },
        },
      },
    },
  })
}

export type CustomerProfileRecord = NonNullable<Awaited<ReturnType<typeof readCustomerProfileRecord>>>

/** SIP/Sipuni qo'ng'iroqlari Call jadvalida emas, faqat suhbatdagi xabar sifatida saqlanadi. */
export async function readSipCallMessages(workspaceId: string, contactId: string) {
  const where: Prisma.MessageWhereInput = {
    workspaceId,
    deletedAt: null,
    callType: { not: null },
    conversation: { workspaceId, contactId, channelAccount: { provider: Provider.sip } },
  }
  const [messages, total] = await Promise.all([
    prisma.message.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: CUSTOMER_PROFILE_CALL_LIMIT,
      select: {
        id: true,
        direction: true,
        callType: true,
        callDurationSeconds: true,
        mediaUrl: true,
        createdAt: true,
        conversation: {
          select: { externalChatId: true, channelAccount: { select: { externalId: true } } },
        },
      },
    }),
    prisma.message.count({ where }),
  ])
  return { messages, total }
}

export type SipCallMessageRecord = Awaited<ReturnType<typeof readSipCallMessages>>["messages"][number]

/** Lid holati (standart kod yoki maxsus bosqich ID'si) → doskada ko'rinadigan bosqich nomi */
export async function readLeadStatusLabels(workspaceId: string, statuses: string[]): Promise<Map<string, string>> {
  if (statuses.length === 0) return new Map()

  const candidateIds = (status: string) =>
    getLeadStageCandidateIds(workspaceId, normalizeLeadStageId(status) ?? status)
  // O'chirilgan bosqichda qolgan lid ham nomi bilan ko'rinsin
  const rows = await prisma.stage.findMany({
    where: { workspaceId, id: { in: statuses.flatMap((status) => [...candidateIds(status)]) } },
    select: { id: true, name: true },
  })
  const names = new Map([...getDefaultLeadStages(), ...rows].map((stage) => [stage.id, stage.name]))

  return new Map(
    statuses.map((status) => {
      const [stageId, storedId] = candidateIds(status)
      return [status, names.get(storedId) ?? names.get(stageId) ?? "Noma'lum bosqich"]
    })
  )
}

export function buildEntityRefs(contact: CustomerProfileRecord): EntityRef[] {
  return [
    { entityType: "contact", entityId: contact.id, sourceLabel: "Mijoz" },
    ...contact.leads.map((lead) => ({
      entityType: "lead" as const,
      entityId: lead.id,
      sourceLabel: lead.title ?? lead.name ?? "Lid",
    })),
    ...contact.deals.map((deal) => ({
      entityType: "deal" as const,
      entityId: deal.id,
      sourceLabel: deal.title,
    })),
  ]
}

export async function readCustomFieldValues(workspaceId: string, refs: EntityRef[]) {
  return prisma.customFieldValue.findMany({
    where: {
      workspaceId,
      OR: refs.map((ref) => ({ entityType: ref.entityType, entityId: ref.entityId })),
    },
    include: {
      field: {
        select: { id: true, key: true, label: true, type: true },
      },
    },
    // Sozlamalardagi maydon tartibi — mijoz oynasi va tahrirlash formasidagi kabi
    orderBy: [{ field: { order: "asc" } }, { createdAt: "desc" }],
  })
}

export type CustomValueRecord = Awaited<ReturnType<typeof readCustomFieldValues>>[number]
