import { NextRequest, NextResponse } from "next/server"
import { CustomFieldEntityType, Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { GENERAL_SERVICE_TYPE_KEY } from "@/lib/service-types"
import { getServiceTypeByKey } from "@/lib/server/service-types"
import { slugifyLeadSource } from "@/lib/server/lead-sources"
import { contactSearchSchema } from "@/lib/validations/schemas"

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "contacts", "view"))) {
    return NextResponse.json({ error: "Missing permission: contacts:view" }, { status: 403 })
  }

  const url = new URL(req.url)
  const validation = contactSearchSchema.safeParse(Object.fromEntries(url.searchParams))
  if (!validation.success) {
    return NextResponse.json(
      { error: "Invalid search parameters", issues: validation.error.flatten() },
      { status: 400 }
    )
  }

  const { q, includeArchived, page, limit, leadSource, leadSourceId, ownerId } = validation.data
  const take = limit
  const workspaceId = auth.workspace.id
  const canViewAllContacts = await hasPermissionForAuth(auth, "contacts:view_all")

  if (!canViewAllContacts && ownerId && ownerId !== auth.user.id) {
    return NextResponse.json({ error: "Missing permission: contacts:view_all" }, { status: 403 })
  }

  const effectiveOwnerId = canViewAllContacts ? ownerId : auth.user.id

  const where: Prisma.ContactWhereInput = {
    workspaceId,
    deletedAt: null,
    ...(includeArchived ? {} : { archivedAt: null }),
    ...(effectiveOwnerId ? { ownerId: effectiveOwnerId } : {}),
  }

  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { phone: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      {
        identities: {
          some: {
            OR: [
              { externalId: { contains: q, mode: "insensitive" } },
              { username: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
            ],
          },
        },
      },
    ]
  }

  if (leadSource) where.leadSource = { slug: slugifyLeadSource(leadSource) }
  if (leadSourceId) where.leadSourceId = leadSourceId

  const total = await prisma.contact.count({ where })
  const totalPages = total === 0 ? 1 : Math.ceil(total / limit)
  const currentPage = Math.min(Math.max(page, 1), totalPages)
  const skip = (currentPage - 1) * limit

  const [
    contacts,
    leadSources,
    generalServiceType,
    members
  ] = await Promise.all([
    prisma.contact.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        avatarUrl: true,
        archivedAt: true,
        createdAt: true,
        ownerId: true,
        serviceTypeId: true,
        universityId: true,
        facultyId: true,
        programId: true,
        leadSourceId: true,
        workspaceId: true,
        identities: {
          select: {
            id: true,
            provider: true,
            externalId: true,
            username: true,
            phone: true,
          },
        },
        owner: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
          },
        },
        leadSource: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
        serviceType: {
          select: {
            id: true,
            key: true,
            name: true,
          },
        },
        university: {
          select: {
            id: true,
            name: true,
          },
        },
        faculty: {
          select: {
            id: true,
            name: true,
          },
        },
        program: {
          select: {
            id: true,
            name: true,
            degree: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take,
      skip,
    }),
    prisma.leadSource.findMany({
      where: { workspaceId, active: true },
      select: { id: true, name: true, slug: true },
      orderBy: { name: "asc" },
    }),
    getServiceTypeByKey(workspaceId, GENERAL_SERVICE_TYPE_KEY),
    prisma.workspaceMember.findMany({
      where: {
        workspaceId,
      },
      select: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    }),
  ])

  const contactIds = contacts.map((c) => c.id)
  const customFieldDefinitions = generalServiceType
    ? await prisma.customFieldDefinition.findMany({
        where: {
          workspaceId,
          entityType: CustomFieldEntityType.contact,
          serviceTypeId: generalServiceType.id,
          deletedAt: null,
        },
        select: {
          id: true,
          key: true,
          label: true,
          type: true,
          optionsJson: true,
          required: true,
          order: true,
        },
        orderBy: { order: "asc" },
      })
    : []

  const customFieldsData =
    contactIds.length > 0
      ? await prisma.customFieldValue.findMany({
          where: {
            workspaceId,
            entityType: CustomFieldEntityType.contact,
            entityId: { in: contactIds },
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
      : []

  const cfByContact = new Map<string, typeof customFieldsData>()
  for (const cf of customFieldsData) {
    const list = cfByContact.get(cf.entityId) || []
    list.push(cf)
    cfByContact.set(cf.entityId, list)
  }

  return NextResponse.json({
    contacts: contacts.map((c) => ({
      ...c,
      customFields: cfByContact.get(c.id) || [],
    })),
    total,
    page: currentPage,
    limit,
    totalPages,
    metadata: {
      leadSources,
      customFields: customFieldDefinitions,
      members,
    },
  })
})
