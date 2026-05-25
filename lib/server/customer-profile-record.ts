import { prisma } from "@/lib/server/db"

export type EntityType = "contact" | "lead" | "deal"

export interface EntityRef {
  entityType: EntityType
  entityId: string
  sourceLabel: string
}

export async function readCustomerProfileRecord(workspaceId: string, contactId: string) {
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
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, title: true, status: true, fileName: true, fileUrl: true, publicUrl: true, createdAt: true, updatedAt: true },
      },
      calls: {
        orderBy: { startedAt: "desc" },
        take: 50,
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
        where: { deletedAt: null },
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
        where: { deletedAt: null },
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
    },
  })
}

export type CustomerProfileRecord = NonNullable<Awaited<ReturnType<typeof readCustomerProfileRecord>>>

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
    orderBy: { createdAt: "desc" },
  })
}

export type CustomValueRecord = Awaited<ReturnType<typeof readCustomFieldValues>>[number]
