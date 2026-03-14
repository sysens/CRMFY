import { NextRequest, NextResponse } from "next/server"
import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"
import { prisma } from "@/lib/server/db"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { GENERAL_SERVICE_TYPE_KEY } from "@/lib/service-types"
import { getServiceTypeByKey } from "@/lib/server/service-types"
import { slugifyLeadSource } from "@/lib/server/lead-sources"
import { contactSearchSchema } from "@/lib/validations/schemas"

interface ContactListIdentityRow {
  id: string
  provider: string
  externalId: string
  username: string | null
  phone: string | null
}

interface ContactListOwnerRow {
  id: string
  name: string | null
  email: string
  avatarUrl: string | null
}

interface ContactListLeadSourceRow {
  id: string
  name: string
  slug: string
}

interface ContactListServiceTypeRow {
  id: string
  key: string
  name: string
}

interface ContactListNamedRelationRow {
  id: string
  name: string
}

interface ContactListProgramRow extends ContactListNamedRelationRow {
  degree: string | null
}

interface ContactListRow {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  avatarUrl: string | null
  archivedAt: Date | null
  createdAt: Date
  ownerId: string | null
  serviceTypeId: string | null
  universityId: string | null
  facultyId: string | null
  programId: string | null
  leadSourceId: string | null
  workspaceId: string
  identities: ContactListIdentityRow[]
  owner: ContactListOwnerRow | null
  leadSource: ContactListLeadSourceRow | null
  serviceType: ContactListServiceTypeRow | null
  university: ContactListNamedRelationRow | null
  faculty: ContactListNamedRelationRow | null
  program: ContactListProgramRow | null
}

interface ContactCustomFieldDefinitionRow {
  id: string
  key: string
  label: string
  type: string
  optionsJson: unknown
  required: boolean
  order: number
}

interface ContactCustomFieldValueRow {
  id: string
  entityId: string
  valueString: string | null
  valueNumber: number | null
  valueBool: boolean | null
  valueDate: Date | null
  valueJson: unknown
  fieldId: string
  field: {
    id: string
    key: string
    label: string
    type: string
    optionsJson: unknown
  } | null
}

interface WorkspaceMemberMetadataRow {
  user: {
    id: string
    name: string | null
    email: string
  }
}

const INSENSITIVE_MODE = "insensitive" as const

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

  const where = {
    workspaceId,
    deletedAt: null,
    ...(includeArchived ? {} : { archivedAt: null }),
    ...(effectiveOwnerId ? { ownerId: effectiveOwnerId } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: INSENSITIVE_MODE } },
            { phone: { contains: q, mode: INSENSITIVE_MODE } },
            { email: { contains: q, mode: INSENSITIVE_MODE } },
            {
              identities: {
                some: {
                  OR: [
                    { externalId: { contains: q, mode: INSENSITIVE_MODE } },
                    { username: { contains: q, mode: INSENSITIVE_MODE } },
                    { phone: { contains: q, mode: INSENSITIVE_MODE } },
                  ],
                },
              },
            },
          ],
        }
      : {}),
    ...(leadSource ? { leadSource: { slug: slugifyLeadSource(leadSource) } } : {}),
    ...(leadSourceId ? { leadSourceId } : {}),
  }

  const total = await prisma.contact.count({ where })
  const totalPages = total === 0 ? 1 : Math.ceil(total / limit)
  const currentPage = Math.min(Math.max(page, 1), totalPages)
  const skip = (currentPage - 1) * limit

  const [rawContacts, leadSources, generalServiceType, rawMembers] = await Promise.all([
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

  const contacts = rawContacts as unknown as ContactListRow[]
  const members = rawMembers as unknown as WorkspaceMemberMetadataRow[]

  const contactIds = contacts.map((contact: ContactListRow) => contact.id)
  const customFieldDefinitions = generalServiceType
    ? ((await prisma.customFieldDefinition.findMany({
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
      })) as ContactCustomFieldDefinitionRow[])
    : []

  const customFieldsData =
    contactIds.length > 0
      ? ((await prisma.customFieldValue.findMany({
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
        })) as ContactCustomFieldValueRow[])
      : []

  const cfByContact = new Map<string, ContactCustomFieldValueRow[]>()
  for (const cf of customFieldsData) {
    const list = cfByContact.get(cf.entityId) || []
    list.push(cf)
    cfByContact.set(cf.entityId, list)
  }

  return NextResponse.json({
    contacts: contacts.map((contact: ContactListRow) => ({
      ...contact,
      customFields: cfByContact.get(contact.id) || [],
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
