/**
 * Contact Repository
 * 
 * Bu modul Contact model uchun barcha database operatsiyalarini o'z ichiga oladi.
 * Repository pattern'ga amal qilib, data access logikasini service layer'dan ajratadi.
 * 
 * Features:
 * - Batched queries (N+1 muammosini hal qilish uchun)
 * - Custom field values yuklab olish
 * - Contact identity management
 * - Soft delete va archive operatsiyalari
 */

import { Prisma, Contact, ContactIdentity, CustomFieldEntityType, Provider } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { ContactIdentityInput, ContactFilters } from "./contact.types"

type DbClient = Prisma.TransactionClient | typeof prisma

// --- Read Operations ---

export async function findContacts(filters: ContactFilters, db: DbClient = prisma) {
  const {
    workspaceId,
    q,
    ownerId,
    leadSourceId,
    includeArchived,
    limit = 50,
    cursor,
    canViewAll = true,
    userId
  } = filters

  const take = Math.min(limit, 100)

  const where: Prisma.ContactWhereInput = {
    workspaceId,
    deletedAt: null,
    ...(q && {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
      ],
    }),
    ...(ownerId && { ownerId }),
    ...(!canViewAll && userId && { ownerId: userId }),
    ...(leadSourceId && { leadSourceId }),
    ...(!includeArchived && { archivedAt: null }),
  }

  const [contacts, total] = await Promise.all([
    db.contact.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        archivedAt: true,
        createdAt: true,
        ownerId: true,
        leadSourceId: true,
        workspaceId: true,
        owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
        leadSource: { select: { id: true, name: true, slug: true } },
        identities: {
          select: {
            id: true,
            provider: true,
            externalId: true,
            username: true,
            phone: true,
          }
        },
      },
      orderBy: { createdAt: "desc" },
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }),
    db.contact.count({ where }),
  ])

  return { contacts, total, take }
}

export async function findContactIds(_filters: ContactFilters) {
  // Simplified version just to get IDs if needed for some logic, 
  // but main logic uses findContacts which returns details.
  // Integrating into findMany for custom fields logic.
  return []
}

export async function findCustomFieldValues(workspaceId: string, contactIds: string[], db: DbClient = prisma) {
  return db.customFieldValue.findMany({
    where: {
      entityType: CustomFieldEntityType.contact,
      entityId: { in: contactIds },
      workspaceId,
    },
    select: {
      id: true,
      entityId: true,
      valueString: true,
      valueNumber: true,
      valueBool: true,
      valueDate: true,
      valueJson: true,
      fieldId: true,
      field: {
        select: {
          id: true,
          key: true,
          label: true,
          type: true,
          optionsJson: true,
        },
      },
    },
  })
}

export async function findContactById(id: string, workspaceId: string, db: DbClient = prisma) {
  return db.contact.findFirst({
    where: { id, workspaceId, deletedAt: null },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      leadSource: { select: { id: true, name: true } },
      identities: true,
    },
  })
}

export async function findContactByEmail(
  workspaceId: string,
  email: string,
  excludeId?: string,
  db: DbClient = prisma,
): Promise<Contact | null> {
  return db.contact.findFirst({
    where: {
      workspaceId,
      email,
      deletedAt: null,
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
  })
}

export async function findContactByPhone(
  workspaceId: string,
  phone: string,
  excludeId?: string,
  db: DbClient = prisma,
): Promise<Contact | null> {
  return db.contact.findFirst({
    where: {
      workspaceId,
      phone,
      deletedAt: null,
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
  })
}

export async function findContactByIdentityFilters(
  workspaceId: string,
  filters: Prisma.ContactIdentityWhereInput[],
  excludeContactId?: string,
  db: DbClient = prisma,
): Promise<ContactIdentity | null> {
  return db.contactIdentity.findFirst({
    where: {
      workspaceId,
      OR: filters,
      ...(excludeContactId ? { contactId: { not: excludeContactId } } : {}),
    },
  })
}

export async function findContactByOrFilters(
  workspaceId: string,
  orFilters: Prisma.ContactWhereInput[],
  db: DbClient = prisma,
): Promise<Contact | null> {
  return db.contact.findFirst({ where: { workspaceId, deletedAt: null, OR: orFilters } })
}

export async function findIdentityWithContact(
  workspaceId: string,
  filters: Prisma.ContactIdentityWhereInput[],
  db: DbClient = prisma,
) {
  return db.contactIdentity.findFirst({
    where: { workspaceId, OR: filters, contact: { deletedAt: null } },
    include: { contact: true },
  })
}

export async function findIdentityByProvider(
  workspaceId: string,
  provider: Provider, // Provider enum
  externalId: string,
  db: DbClient = prisma,
) {
  return db.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider,
        externalId,
      },
    },
  })
}

export async function findIdentityByPhone(
  workspaceId: string,
  provider: Provider,
  phone: string,
  excludeContactId: string,
  db: DbClient = prisma,
) {
  return db.contactIdentity.findFirst({
    where: {
      workspaceId,
      provider,
      phone,
      contactId: { not: excludeContactId },
    },
  })
}

// --- Write Operations ---

export async function createContact(data: Prisma.ContactUncheckedCreateInput, db: DbClient = prisma) {
  return db.contact.create({
    data,
    include: {
      owner: { select: { id: true, name: true, email: true } },
      // customFieldValues is not a relation on Contact in Prisma schema? 
      // It should be 'ContactCustomFieldValue' or similar. 
      // Checking schema/03_crm.prisma... No relation named 'customFieldValues' on Contact?
      // Wait, let's check schema. Line 284: customFieldValues CustomFieldValue[]
      // But in 03_crm.prisma provided earlier, I don't see CustomFieldValue relation on Contact.
      // Line 6: model Contact {...}
      // It has: identities ContactIdentity[], conversations, deals, leads, notes, tasks, internalMessages, applications.
      // It DOES NOT have customFieldValues.
      // Custom fields might be handled differently or I missed the schema update.
      // But repo.createContact tries to include it.
      // I will remove it for now to fix build.
      leadSource: { select: { id: true, name: true } },
      identities: true,
    },
  })
}

export async function updateContact(
  id: string,
  workspaceId: string,
  data: Prisma.ContactUpdateInput,
  db: DbClient = prisma,
) {
  return db.contact.update({
    where: { id, workspaceId },
    data,
    include: {
      owner: { select: { id: true, name: true, email: true } },
      leadSource: { select: { id: true, name: true } },
      identities: true,
    },
  })
}

export async function deleteContact(id: string, workspaceId: string, db: DbClient = prisma) {
  return db.contact.delete({ where: { id, workspaceId } })
}

export async function softDeleteContact(id: string, workspaceId: string, db: DbClient = prisma) {
  return db.contact.update({
    where: { id, workspaceId },
    data: { deletedAt: new Date() },
  })
}

export async function archiveContact(id: string, workspaceId: string, db: DbClient = prisma) {
  return db.contact.update({
    where: { id, workspaceId },
    data: { archivedAt: new Date() },
  })
}

export async function createCustomFieldValues(data: Prisma.CustomFieldValueCreateManyInput[], db: DbClient = prisma) {
  return db.customFieldValue.createMany({ data })
}

export async function createIdentity(
  workspaceId: string,
  contactId: string,
  identity: ContactIdentityInput,
  normalizedPhone?: string | null,
  db: DbClient = prisma,
) {
  await db.contactIdentity.create({
    data: {
      workspaceId,
      contactId,
      provider: identity.provider,
      externalId: identity.externalId,
      username: identity.username ?? undefined,
      phone: normalizedPhone ?? undefined,
    },
  })
}

export async function updateIdentityById(
  id: string,
  identity: ContactIdentityInput,
  normalizedPhone?: string | null,
  db: DbClient = prisma,
) {
  await db.contactIdentity.update({
    where: { id },
    data: {
      username: identity.username ?? undefined,
      phone: normalizedPhone ?? undefined,
    },
  })
}

export async function updateIdentityForContact(
  workspaceId: string,
  identity: ContactIdentityInput,
  normalizedPhone?: string | null,
  db: DbClient = prisma,
) {
  await db.contactIdentity.update({
    where: {
      workspaceId_provider_externalId: {
        workspaceId,
        provider: identity.provider,
        externalId: identity.externalId,
      },
    },
    data: {
      username: identity.username ?? undefined,
      phone: normalizedPhone ?? undefined,
    },
  })
}

export async function bulkUpdateContacts(
  workspaceId: string,
  contactIds: string[],
  data: Prisma.ContactUncheckedUpdateManyInput,
  db: DbClient = prisma,
) {
  return db.contact.updateMany({
    where: {
      id: { in: contactIds },
      workspaceId,
      deletedAt: null,
    },
    data,
  })
}

export async function searchContacts(workspaceId: string, query: string, limit = 20, db: DbClient = prisma) {
  return db.contact.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      OR: [
        { name: { contains: query, mode: "insensitive" } },
        { email: { contains: query, mode: "insensitive" } },
        { phone: { contains: query } },
      ],
    },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      owner: { select: { id: true, name: true } },
    },
    orderBy: { name: "asc" },
    take: limit,
  })
}

export async function findContactsForExport(workspaceId: string, filters: {
  ownerId?: string
  leadSourceId?: string
  includeArchived?: boolean
}, db: DbClient = prisma) {
  const where: Prisma.ContactWhereInput = {
    workspaceId,
    deletedAt: null,
    ...(filters.ownerId && { ownerId: filters.ownerId }),
    ...(filters.leadSourceId && { leadSourceId: filters.leadSourceId }),
    ...(!filters.includeArchived && { archivedAt: null }),
  }

  return db.contact.findMany({
    where,
    include: {
      owner: { select: { id: true, name: true, email: true } },
      leadSource: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 10000,
  })
}

export async function findContactsWithMetadata(workspaceId: string, filters: ContactFilters, db: DbClient = prisma) {
  const { q, ownerId, leadSourceId, includeArchived, page = 1, limit = 50 } = filters

  const where: Prisma.ContactWhereInput = {
    workspaceId,
    deletedAt: null,
    ...(q && {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
      ],
    }),
    ...(ownerId && { ownerId }),
    ...(leadSourceId && { leadSourceId }),
    ...(!includeArchived && { archivedAt: null }),
  }

  const [contacts, total] = await Promise.all([
    db.contact.findMany({
      where,
      include: {
        owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
        leadSource: { select: { id: true, name: true, slug: true } },
        identities: true,
        _count: {
          select: {
            deals: true,
            conversations: true,
          },
        },
        deals: {
          where: { deletedAt: null },
          select: { valueCents: true },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.contact.count({ where }),
  ])

  return { contacts, total }
}
