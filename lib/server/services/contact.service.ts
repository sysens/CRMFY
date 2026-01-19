import { prisma } from "../db"
import { logger } from "../logger"
import { cache } from "../cache"
import { CustomFieldEntityType, Provider, type Prisma } from "@prisma/client"
import { cachedQuery, getCacheKey, CACHE_STRATEGIES, invalidateEntityCache } from "../db/cache"

export interface ContactFilters {
  workspaceId: string
  q?: string
  ownerId?: string
  leadSourceId?: string
  includeArchived?: boolean
  page?: number
  limit?: number
  cursor?: string
  canViewAll?: boolean
  userId?: string
}

export interface ContactCreateInput {
  workspaceId: string
  name?: string
  phone?: string
  email?: string
  ownerId?: string
  leadSourceId?: string
  identities?: Array<{
    provider: string
    externalId: string
    username?: string
  }>
  customFields?: Array<{
    fieldId: string
    value: unknown
  }>
}

export interface ContactListResult {
  data: any[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
    nextCursor: string | null
    hasMore: boolean
  }
}

const CACHE_TTL = 300

export class ContactService {
  async findMany(filters: ContactFilters): Promise<ContactListResult> {
    const { 
      workspaceId, 
      q, 
      ownerId, 
      leadSourceId, 
      includeArchived, 
      page = 1, 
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

    const shouldCache = !q && !leadSourceId && !ownerId && !cursor && page === 1
    const cacheKey = getCacheKey("contacts", workspaceId, `list:${page}:${limit}`)

    const fetchData = async () => {
      const [contacts, total] = await Promise.all([
        prisma.contact.findMany({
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
        prisma.contact.count({ where }),
      ])

      const contactIds = contacts.map(c => c.id)
      const customFieldValues = await prisma.customFieldValue.findMany({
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

      const cfvByContactId = customFieldValues.reduce((acc, cfv) => {
        if (!acc[cfv.entityId]) acc[cfv.entityId] = []
        acc[cfv.entityId].push(cfv)
        return acc
      }, {} as Record<string, typeof customFieldValues>)

      const contactsWithCfv = contacts.map(c => ({
        ...c,
        customFieldValues: cfvByContactId[c.id] || [],
      }))

      return { contacts: contactsWithCfv, total }
    }

    const { contacts, total } = shouldCache
      ? await cachedQuery(cacheKey, fetchData, { 
          ttl: CACHE_STRATEGIES.contacts.ttl, 
          tags: [`contacts:${workspaceId}`] 
        })
      : await fetchData()

    const hasMore = contacts.length > take
    const resultContacts = hasMore ? contacts.slice(0, -1) : contacts
    const nextCursor = hasMore ? resultContacts[resultContacts.length - 1]?.id : null

    return {
      data: resultContacts.map(c => ({ ...c, customFields: c.customFieldValues || [] })),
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
    const cached = await cache.get<typeof contact>(cacheKey)
    if (cached) return cached

    const contact = await prisma.contact.findFirst({
      where: { id, workspaceId, deletedAt: null },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        leadSource: { select: { id: true, name: true } },
        identities: true,
      },
    })

    if (contact) {
      await cache.set(cacheKey, contact, CACHE_TTL)
    }

    return contact
  }

  async create(input: ContactCreateInput) {
    const { workspaceId, customFields, identities, ...data } = input

    const contact = await prisma.contact.create({
      data: {
        ...data,
        workspaceId,
        identities: identities ? {
          create: identities.map(i => ({
            workspaceId,
            provider: i.provider as Provider,
            externalId: i.externalId,
            username: i.username,
          })),
        } : undefined,
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        leadSource: { select: { id: true, name: true } },
        identities: true,
      },
    })

    if (customFields?.length) {
      await prisma.customFieldValue.createMany({
      data: customFields.map(cf => ({
        workspaceId,
        entityType: CustomFieldEntityType.contact,
        entityId: contact.id,
        fieldId: cf.fieldId,
        valueJson: cf.value as Prisma.InputJsonValue,
      })),
      })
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

    const contact = await prisma.contact.update({
      where: { id, workspaceId },
      data: updateData,
      include: {
        owner: { select: { id: true, name: true, email: true } },
        leadSource: { select: { id: true, name: true } },
        identities: true,
      },
    })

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
      await prisma.contact.delete({ where: { id, workspaceId } })
    } else {
      await prisma.contact.update({
        where: { id, workspaceId },
        data: { deletedAt: new Date() },
      })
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
    await prisma.contact.update({
      where: { id, workspaceId },
      data: { archivedAt: new Date() },
    })

    await cache.del(`contact:${id}`)
    await invalidateEntityCache("contacts", workspaceId)

    logger.info({
      type: "business_event",
      event: "contact_archived",
      contactId: id,
      workspaceId,
    })
  }
}

export const contactService = new ContactService()
