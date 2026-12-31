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

import { Prisma } from "@prisma/client"
import type { InputJsonValue } from "@prisma/client/runtime/client"
import { phoneLookupCandidates } from "@/lib/shared/phone"
import { CustomFieldEntityType, TimelineEntityType, type Provider } from "@/lib/shared/prisma-enums"
import { buildContactSearchWhere } from "@/lib/server/contact-search"
import { prisma } from "@/lib/server/db"
import {
  ContactIdentityInput,
  ContactFilters,
type ContactExportRow,
  type ContactMetadataRow,
  type ContactCustomFieldValueRow,
  type ContactWithDetails,
  type ContactIdentityRecord,
  type ContactRecord,
} from "./contact.types"

type DbClient = Prisma.TransactionClient | typeof prisma
type ContactIdentityLookupFilter =
  | { provider: Provider; externalId: string }
  | { provider: Provider; username: string }
  | { provider: Provider; phone: string }
  | { provider: Provider; phone: { in: string[] } }
type ContactLookupFilter = { email: string } | { phone: string } | { phone: { in: string[] } }

interface ContactIdentityWithContactRecord extends ContactIdentityRecord {
  contact: ContactRecord | null
}

interface ContactCreateData {
  workspaceId: string
  name?: string | null
  email?: string | null
  phone?: string | null
  ownerId?: string | null
  leadSourceId?: string | null
  identities?: {
    create: Array<{
      provider: Provider
      externalId: string
      username?: string | null
    }>
  }
}

interface ContactUpdateData {
  name?: string | null
  email?: string | null
  phone?: string | null
  ownerId?: string | null
  leadSourceId?: string | null
}

interface ContactCustomFieldValueCreateData {
  workspaceId: string
  entityType: CustomFieldEntityType
  entityId: string
  fieldId: string
  valueJson: InputJsonValue
}

interface ContactUpdateManyData {
  ownerId?: string | null
  leadSourceId?: string | null
}

// --- Read Operations ---

export async function findContacts(
  filters: ContactFilters,
  db: DbClient = prisma,
): Promise<{ contacts: ContactWithDetails[]; total: number; take: number }> {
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

  const where = {
    workspaceId,
    deletedAt: null,
    ...(q && buildContactSearchWhere(q)),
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

  return { contacts: contacts as unknown as ContactWithDetails[], total, take }
}

export async function findContactIds(_filters: ContactFilters) {
  // Simplified version just to get IDs if needed for some logic, 
  // but main logic uses findContacts which returns details.
  // Integrating into findMany for custom fields logic.
  return []
}

export async function findCustomFieldValues(
  workspaceId: string,
  contactIds: string[],
  db: DbClient = prisma,
): Promise<ContactCustomFieldValueRow[]> {
  return (await db.customFieldValue.findMany({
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
  })) as ContactCustomFieldValueRow[]
}

export async function findContactByEmail(
  workspaceId: string,
  email: string,
  excludeId?: string,
  db: DbClient = prisma,
): Promise<ContactRecord | null> {
  return (await db.contact.findFirst({
    where: {
      workspaceId,
      email,
      deletedAt: null,
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
  })) as ContactRecord | null
}

export async function findContactByPhone(
  workspaceId: string,
  phone: string,
  excludeId?: string,
  db: DbClient = prisma,
): Promise<ContactRecord | null> {
  return (await db.contact.findFirst({
    where: {
      workspaceId,
      phone,
      deletedAt: null,
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
  })) as ContactRecord | null
}

/** Telefon nomzodlaridan (normallashtirilgan + eski formatlar) biri bo'yicha */
export async function findContactByPhoneCandidates(
  workspaceId: string,
  phones: string[],
  excludeId?: string,
  db: DbClient = prisma,
): Promise<ContactRecord | null> {
  if (phones.length === 0) return null
  return (await db.contact.findFirst({
    where: {
      workspaceId,
      phone: { in: phones },
      deletedAt: null,
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
  })) as ContactRecord | null
}

export async function findContactByIdentityFilters(
  workspaceId: string,
  filters: ContactIdentityLookupFilter[],
  excludeContactId?: string,
  db: DbClient = prisma,
): Promise<ContactIdentityRecord | null> {
  return (await db.contactIdentity.findFirst({
    where: {
      workspaceId,
      OR: filters,
      ...(excludeContactId ? { contactId: { not: excludeContactId } } : {}),
    },
  })) as ContactIdentityRecord | null
}

export async function findContactByOrFilters(
  workspaceId: string,
  orFilters: ContactLookupFilter[],
  db: DbClient = prisma,
): Promise<ContactRecord | null> {
  return (await db.contact.findFirst({
    where: { workspaceId, deletedAt: null, OR: orFilters },
  })) as ContactRecord | null
}

export async function findIdentityWithContact(
  workspaceId: string,
  filters: ContactIdentityLookupFilter[],
  db: DbClient = prisma,
): Promise<ContactIdentityWithContactRecord | null> {
  return (await db.contactIdentity.findFirst({
    where: { workspaceId, OR: filters, contact: { deletedAt: null } },
    include: { contact: true },
  })) as ContactIdentityWithContactRecord | null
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

export async function createContact(data: ContactCreateData, db: DbClient = prisma) {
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
  data: ContactUpdateData,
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

/**
 * Savatchadagi mijoz yana yozsa, kontakti ro'yxatga qaytadi. Telefoni yoki emaili shu orada boshqa faol
 * kontaktga o'tgan bo'lsa (ular faol kontaktlar orasida yagona), kanal identity'si o'sha kontaktga ulanadi.
 *
 * @returns suhbat bog'lanishi kerak bo'lgan kontakt ID'si
 */
export async function restoreContactOnInbound(
  input: { workspaceId: string; contactId: string; provider: Provider },
  db: DbClient = prisma,
): Promise<string> {
  const { workspaceId, contactId, provider } = input
  const contact = await db.contact.findUnique({
    where: { id: contactId, workspaceId },
    select: { phone: true, email: true, deletedAt: true },
  })
  if (!contact?.deletedAt) return contactId

  const liveContact =
    (await findContactByPhoneCandidates(workspaceId, phoneLookupCandidates(contact.phone), undefined, db)) ??
    (contact.email ? await findContactByEmail(workspaceId, contact.email, undefined, db) : null)
  if (liveContact) {
    await db.contactIdentity.updateMany({
      where: { workspaceId, contactId, provider },
      data: { contactId: liveContact.id },
    })
    return liveContact.id
  }

  const restored = await db.contact.updateMany({
    where: { id: contactId, workspaceId, deletedAt: { not: null } },
    data: { deletedAt: null },
  })
  if (restored.count > 0) {
    await db.timelineEvent.create({
      data: {
        workspaceId,
        entityType: TimelineEntityType.contact,
        entityId: contactId,
        type: "contact.restored",
        payloadJson: { provider },
      },
    })
  }
  return contactId
}

/** Chatga bog'langan faol kontakt. Xodim uni qo'lda tanlagan bo'lishi mumkin, yangi xabar buni o'zgartirmasin. */
export async function findLinkedContactId(
  chat: { workspaceId: string; channelAccountId: string; externalChatId: string },
  db: DbClient = prisma,
): Promise<string | null> {
  const linked = await db.conversation.findUnique({
    where: { workspaceId_channelAccountId_externalChatId: chat },
    select: { contact: { select: { id: true, deletedAt: true } } },
  })
  return linked?.contact && !linked.contact.deletedAt ? linked.contact.id : null
}

export async function archiveContact(id: string, workspaceId: string, db: DbClient = prisma) {
  return db.contact.update({
    where: { id, workspaceId },
    data: { archivedAt: new Date() },
  })
}

export async function createCustomFieldValues(data: ContactCustomFieldValueCreateData[], db: DbClient = prisma) {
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
  data: ContactUpdateManyData,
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
      ...buildContactSearchWhere(query),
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
}, db: DbClient = prisma): Promise<ContactExportRow[]> {
  const where = {
    workspaceId,
    deletedAt: null,
    ...(filters.ownerId && { ownerId: filters.ownerId }),
    ...(filters.leadSourceId && { leadSourceId: filters.leadSourceId }),
    ...(!filters.includeArchived && { archivedAt: null }),
  }

  return (await db.contact.findMany({
    where,
    include: {
      owner: { select: { id: true, name: true, email: true } },
      leadSource: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 10000,
  })) as ContactExportRow[]
}

export async function findContactsWithMetadata(
  workspaceId: string,
  filters: ContactFilters,
  db: DbClient = prisma,
): Promise<{ contacts: ContactMetadataRow[]; total: number }> {
  const { q, ownerId, leadSourceId, includeArchived, page = 1, limit = 50 } = filters

  const where = {
    workspaceId,
    deletedAt: null,
    ...(q && buildContactSearchWhere(q)),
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

  return { contacts: contacts as unknown as ContactMetadataRow[], total }
}
