import { Prisma } from "@prisma/client"
import {
  PrismaClientKnownRequestError,
  type InputJsonValue,
} from "@prisma/client/runtime/client"
import { CustomFieldEntityType, type Provider } from "@/lib/shared/prisma-enums"
import {
  ContactIdentityInput,
  IdentityConflictError,
  ContactFilters,
  ContactListResult,
  ContactCreateInput,
  CachedContact,
  ContactBulkUpdateInput,
  ContactExportFilters,
  ContactExportRow,
  ContactMetadataRow,
  ExportedContact,
  ContactWithMetadata,
  type ContactRecord,
} from "./contact.types"
import * as repo from "./contact.repository"
import { logger } from "@/lib/server/logger"
import { cache } from "@/lib/server/cache"
import { cachedQuery, getCacheKey, CACHE_STRATEGIES, invalidateEntityCache } from "@/lib/server/db/cache"
import { prisma } from "@/lib/server/db"
import { getWorkspaceSettings } from "@/lib/server/workspace-settings"
import { normalizePhoneNumber, phoneLookupCandidates } from "@/lib/shared/phone"

const CACHE_TTL = 300
type DbClient = Prisma.TransactionClient | typeof prisma
type ContactIdentityWhereClause =
  | { provider: Provider; externalId: string }
  | { provider: Provider; username: string }
  | { provider: Provider; phone: string }
  | { provider: Provider; phone: { in: string[] } }
type ContactWhereClause = { email: string } | { phone: { in: string[] } }

interface ContactUpdateData {
  name?: string | null
  email?: string | null
  phone?: string | null
  ownerId?: string | null
  leadSourceId?: string | null
}

interface ContactBulkUpdateData {
  ownerId?: string | null
  leadSourceId?: string | null
}

// --- Helper Functions ---

export function normalizeEmail(email?: string | null): string | null {
  if (!email) return null
  return email.trim().toLowerCase()
}

/**
 * Telefonni yagona formatga ("+<raqamlar>") keltiradi. `defaultCountry` (workspace
 * settings.country) berilsa — mamlakat kodisiz mahalliy raqamga shu mamlakat kodi qo'shiladi.
 * Yagona normalizator: lib/shared/phone.ts
 */
export function normalizePhone(phone?: string | null, defaultCountry?: string | null): string | null {
  return normalizePhoneNumber(phone, { defaultCountry })
}

/** Workspace mamlakati (telefon normalizatsiyasi uchun); o'qib bo'lmasa — null */
export async function getWorkspacePhoneCountry(workspaceId: string): Promise<string | null> {
  try {
    const settings = await getWorkspaceSettings(workspaceId)
    return settings.country ?? null
  } catch {
    return null
  }
}

export function formatName(name?: string | null): string | null {
  if (!name) return null
  return name
    .trim()
    .split(/\s+/)
    // Faqat kichik harfda yozilgan so'z tuzatiladi: "McDonald", "IT Park", "O'G'LI" foydalanuvchi yozganicha qoladi
    .map((word) => (word === word.toLowerCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(" ")
}

// --- Service Class ---

export class ContactService {
  async findMany(filters: ContactFilters): Promise<ContactListResult> {
    const {
      workspaceId,
      q,
      ownerId,
      leadSourceId,
      page = 1,
      limit = 50,
      cursor,
    } = filters

    const shouldCache = !q && !leadSourceId && !ownerId && !cursor && page === 1
    // Kesh kaliti barcha filtrlarni o'z ichiga oladi (includeArchived ham)
    const cacheKey = getCacheKey(
      "contacts",
      workspaceId,
      `list:${page}:${limit}:archived=${filters.includeArchived ? 1 : 0}:all=${filters.canViewAll === false ? 0 : 1}`
    )

    const fetchData = async () => {
      const { contacts, total, take } = await repo.findContacts(filters)

      const contactIds = contacts.map((contact: (typeof contacts)[number]) => contact.id)
      const customFieldValues = await repo.findCustomFieldValues(workspaceId, contactIds)

      const cfvByContactId = customFieldValues.reduce((acc, cfv: (typeof customFieldValues)[number]) => {
        if (!acc[cfv.entityId]) acc[cfv.entityId] = []
        acc[cfv.entityId].push(cfv)
        return acc
      }, {} as Record<string, typeof customFieldValues>)

      const contactsWithCfv = contacts.map((contact: (typeof contacts)[number]) => ({
        ...contact,
        customFieldValues: cfvByContactId[contact.id] || [],
      }))

      return { contacts: contactsWithCfv, total, take }
    }

    const { contacts, total, take } = shouldCache
      ? await cachedQuery(cacheKey, fetchData, {
        ttl: CACHE_STRATEGIES.contacts.ttl,
        tags: [`contacts:${workspaceId}`]
      })
      : await fetchData()

    const hasMore = contacts.length > take
    const resultContacts = hasMore ? contacts.slice(0, -1) : contacts
    const nextCursor = hasMore ? resultContacts[resultContacts.length - 1]?.id : null

    return {
      data: resultContacts.map((contact: (typeof resultContacts)[number]) => ({
        ...contact,
        customFields: contact.customFieldValues || [],
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        nextCursor,
        hasMore,
      },
    }
  }

  async findById(id: string, workspaceId: string) {
    const cacheKey = `contact:${id}`
    const cached = await cache.get<CachedContact>(cacheKey)
    if (cached) return cached

    const contact = await repo.findContactById(id, workspaceId)

    if (contact) {
      await cache.set(cacheKey, contact, CACHE_TTL)
    }

    return contact
  }

  async create(input: ContactCreateInput) {
    const { workspaceId, customFields, identities, ...data } = input

    const contact = await repo.createContact({
      ...data,
      workspaceId,
      identities: identities ? {
        create: identities.map((identity) => ({
          workspaceId,
          provider: identity.provider as Provider,
          externalId: identity.externalId,
          username: identity.username,
        })),
      } : undefined,
    })

    if (customFields?.length) {
      await repo.createCustomFieldValues(customFields.map((fieldValue) => ({
        workspaceId,
        entityType: CustomFieldEntityType.contact,
        entityId: contact.id,
        fieldId: fieldValue.fieldId,
        valueJson: fieldValue.value as InputJsonValue,
      })))
    }

    await invalidateEntityCache("contacts", workspaceId)

    logger.info({
      type: "business_event",
      event: "contact_created",
      contactId: contact.id,
      workspaceId,
    })

    return contact
  }

  async update(id: string, workspaceId: string, data: Partial<ContactCreateInput>) {
    const { customFields, identities, ...updateData } = data
    void customFields
    void identities
    const contactUpdateData: ContactUpdateData = { ...updateData }

    const contact = await repo.updateContact(id, workspaceId, contactUpdateData)

    await cache.del(`contact:${id}`)
    await invalidateEntityCache("contacts", workspaceId)

    logger.info({
      type: "business_event",
      event: "contact_updated",
      contactId: id,
      workspaceId,
    })

    return contact
  }

  async delete(id: string, workspaceId: string, hard = false) {
    if (hard) {
      await repo.deleteContact(id, workspaceId)
    } else {
      await repo.softDeleteContact(id, workspaceId)
    }

    await cache.del(`contact:${id}`)
    await invalidateEntityCache("contacts", workspaceId)

    logger.info({
      type: "business_event",
      event: hard ? "contact_deleted" : "contact_soft_deleted",
      contactId: id,
      workspaceId,
    })
  }

  async archive(id: string, workspaceId: string) {
    await repo.archiveContact(id, workspaceId)

    await cache.del(`contact:${id}`)
    await invalidateEntityCache("contacts", workspaceId)

    logger.info({
      type: "business_event",
      event: "contact_archived",
      contactId: id,
      workspaceId,
    })
  }

  async bulkUpdate(workspaceId: string, contactIds: string[], data: ContactBulkUpdateInput) {
    if (contactIds.length === 0) {
      return { count: 0 }
    }

    const updateData: ContactBulkUpdateData = {}
    if (data.ownerId !== undefined) updateData.ownerId = data.ownerId
    if (data.leadSourceId !== undefined) updateData.leadSourceId = data.leadSourceId

    const result = await repo.bulkUpdateContacts(workspaceId, contactIds, updateData)

    await invalidateEntityCache("contacts", workspaceId)

    for (const contactId of contactIds) {
      await cache.del(`contact:${contactId}`)
    }

    logger.info({
      type: "business_event",
      event: "contacts_bulk_updated",
      workspaceId,
      contactCount: result.count,
      changes: data,
    })

    return result
  }

  async search(workspaceId: string, query: string, limit = 20) {
    if (!query || query.trim().length < 2) {
      return []
    }

    return repo.searchContacts(workspaceId, query.trim(), limit)
  }

  async export(workspaceId: string, filters: ContactExportFilters): Promise<ExportedContact[]> {
    const contacts = await repo.findContactsForExport(workspaceId, {
      ownerId: filters.ownerId,
      leadSourceId: filters.leadSourceId,
      includeArchived: filters.includeArchived,
    })

    return contacts.map((contact: ContactExportRow) => ({
      id: contact.id,
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
      ownerName: contact.owner?.name || null,
      ownerEmail: contact.owner?.email || null,
      leadSource: contact.leadSource?.name || null,
      createdAt: contact.createdAt.toISOString(),
      archivedAt: contact.archivedAt?.toISOString() || null,
    }))
  }

  async listWithMetadata(filters: ContactFilters) {
    const { contacts, total } = await repo.findContactsWithMetadata(filters.workspaceId, filters)
    const { page = 1, limit = 50 } = filters

    const contactsWithMeta: ContactWithMetadata[] = contacts.map((contact: ContactMetadataRow) => ({
      id: contact.id,
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
      archivedAt: contact.archivedAt,
      createdAt: contact.createdAt,
      ownerId: contact.ownerId,
      leadSourceId: contact.leadSourceId,
      workspaceId: contact.workspaceId,
      owner: contact.owner,
      leadSource: contact.leadSource,
      identities: contact.identities.map((i) => ({
        id: i.id,
        provider: i.provider,
        externalId: i.externalId,
        username: i.username,
        phone: i.phone,
      })),
      dealCount: contact._count.deals,
      conversationCount: contact._count.conversations,
      totalDealValue:
        contact.deals.reduce((sum, deal) => sum + deal.valueCents, 0) / 100,
      lastActivityAt: null,
    }))

    return {
      data: contactsWithMeta,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        nextCursor: null,
        hasMore: page * limit < total,
      },
    }
  }
}

// Keeping the standalone logic functions as well for backward compatibility if needed, 
// using the same repository methods.

export async function assertNoIdentifierConflicts(params: {
  workspaceId: string
  contactId?: string
  email?: string | null
  phone?: string | null
  identities?: ContactIdentityInput[]
  db?: DbClient
  defaultCountry?: string | null
}) {
  const db = params.db ?? prisma
  const normalizedEmail = normalizeEmail(params.email ?? null)
  if (normalizedEmail) {
    const conflict = await repo.findContactByEmail(params.workspaceId, normalizedEmail, params.contactId, db)
    if (conflict) {
      throw new IdentityConflictError("Bu email boshqa kontaktga tegishli")
    }
  }

  const phoneCandidates = phoneLookupCandidates(params.phone ?? null, { defaultCountry: params.defaultCountry })
  if (phoneCandidates.length > 0) {
    const conflict = await repo.findContactByPhoneCandidates(params.workspaceId, phoneCandidates, params.contactId, db)
    if (conflict) {
      throw new IdentityConflictError("Bu telefon raqami boshqa kontaktga tegishli")
    }
  }

  const identityFilters: ContactIdentityWhereClause[] = []
  for (const ident of params.identities ?? []) {
    identityFilters.push({ provider: ident.provider, externalId: ident.externalId })
    if (ident.username) identityFilters.push({ provider: ident.provider, username: ident.username })
    const identityPhoneCandidates = phoneLookupCandidates(ident.phone ?? null, { defaultCountry: params.defaultCountry })
    if (identityPhoneCandidates.length > 0) {
      identityFilters.push({ provider: ident.provider, phone: { in: identityPhoneCandidates } })
    }
  }

  if (identityFilters.length) {
    const conflict = await repo.findContactByIdentityFilters(params.workspaceId, identityFilters, params.contactId, db)
    if (conflict) {
      throw new IdentityConflictError("Bu messenger akkaunti boshqa kontaktga ulangan")
    }
  }
}

export async function findContactByIdentifiers(params: {
  workspaceId: string
  email?: string | null
  phone?: string | null
  identities?: ContactIdentityInput[]
  db?: DbClient
  /** Workspace mamlakati — mahalliy raqamlarni to'g'ri normallashtirish uchun */
  defaultCountry?: string | null
}): Promise<ContactRecord | null> {
  const db = params.db ?? prisma
  const email = normalizeEmail(params.email)
  // Eski formatlar ("+"siz, mamlakat kodisiz) bilan saqlangan yozuvlar ham topilishi uchun nomzodlar
  const phoneCandidates = phoneLookupCandidates(params.phone, { defaultCountry: params.defaultCountry })

  const identityFilters = (params.identities ?? []).flatMap((ident) => {
    const filters: ContactIdentityWhereClause[] = [
      { provider: ident.provider, externalId: ident.externalId },
    ]
    if (ident.username) {
      filters.push({ provider: ident.provider, username: ident.username })
    }
    const identityPhoneCandidates = phoneLookupCandidates(ident.phone, { defaultCountry: params.defaultCountry })
    if (identityPhoneCandidates.length > 0) {
      filters.push({ provider: ident.provider, phone: { in: identityPhoneCandidates } })
    }
    return filters
  })

  if (identityFilters.length > 0) {
    const identity = await repo.findIdentityWithContact(params.workspaceId, identityFilters, db)
    if (identity?.contact) {
      return identity.contact
    }
  }

  const orFilters: ContactWhereClause[] = []
  if (email) orFilters.push({ email })
  if (phoneCandidates.length > 0) orFilters.push({ phone: { in: phoneCandidates } })

  if (orFilters.length === 0) {
    return null
  }

  return repo.findContactByOrFilters(params.workspaceId, orFilters, db)
}

export async function upsertIdentitiesForContact(
  workspaceId: string,
  contactId: string,
  identities: ContactIdentityInput[],
  db: DbClient = prisma,
): Promise<void> {
  for (const ident of identities) {
    const normalizedIdentityPhone = normalizePhone(ident.phone)

    const existingExternal = await repo.findIdentityByProvider(workspaceId, ident.provider, ident.externalId, db)

    if (existingExternal && existingExternal.contactId !== contactId) {
      throw new IdentityConflictError("Bu messenger akkaunti boshqa kontaktga ulangan")
    }

    if (normalizedIdentityPhone) {
      const conflict = await repo.findIdentityByPhone(workspaceId, ident.provider, normalizedIdentityPhone, contactId, db)
      if (conflict) {
        throw new IdentityConflictError("Messenger akkauntidagi telefon boshqa kontaktga ulangan")
      }
    }

    try {
      if (existingExternal) {
        await repo.updateIdentityById(existingExternal.id, ident, normalizedIdentityPhone, db)
      } else {
        await repo.createIdentity(workspaceId, contactId, ident, normalizedIdentityPhone, db)
      }
    } catch (error) {
      if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
        const conflictingExternal = await repo.findIdentityByProvider(workspaceId, ident.provider, ident.externalId, db)
        if (conflictingExternal) {
          if (conflictingExternal.contactId !== contactId) {
            throw new IdentityConflictError("Bu messenger akkaunti boshqa kontaktga ulangan")
          }

          await repo.updateIdentityById(conflictingExternal.id, ident, normalizedIdentityPhone, db)
          continue
        }

        if (normalizedIdentityPhone) {
          const conflictingPhone = await repo.findIdentityByPhone(
            workspaceId,
            ident.provider,
            normalizedIdentityPhone,
            contactId,
            db,
          )
          if (conflictingPhone) {
            throw new IdentityConflictError("Messenger akkauntidagi telefon boshqa kontaktga ulangan")
          }
        }
      }
      throw error
    }
  }
}

export const contactService = new ContactService()
