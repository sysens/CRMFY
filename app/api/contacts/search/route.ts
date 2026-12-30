import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { buildContactSearchWhere } from "@/lib/server/contact-search"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { queryBooleanSchema } from "@/lib/validations/schemas"

const SearchSchema = z.object({
  q: z.string().max(200).optional(),
  hasPhone: queryBooleanSchema.default(false),
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
})

interface ContactSearchIdentityRow {
  id: string
  provider: string
  externalId: string
  username: string | null
  phone: string | null
}

interface ContactSearchRow {
  id: string
  workspaceId: string
  name: string | null
  phone: string | null
  email: string | null
  createdAt: Date
  deletedAt: Date | null
  archivedAt: Date | null
  identities: ContactSearchIdentityRow[]
}

interface ContactSearchCustomFieldRow {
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

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "contacts", "view"))) {
    return NextResponse.json({ error: "Missing permission: contacts:view" }, { status: 403 })
  }
  const url = new URL(req.url)
  const validation = SearchSchema.safeParse(Object.fromEntries(url.searchParams))
  
  if (!validation.success) {
    return NextResponse.json({ error: validation.error.format() }, { status: 400 })
  }

  const { q, hasPhone, page, limit } = validation.data
  const skip = (page - 1) * limit

  const workspaceId = auth.workspace.id
  // list-with-metadata bilan bir xil: contacts:view_all bo'lmasa faqat o'z kontaktlari
  const canViewAllContacts = await hasPermissionForAuth(auth, "contacts:view_all")
  const baseWhere = {
    workspaceId,
    deletedAt: null,
    archivedAt: null,
    ...(canViewAllContacts ? {} : { ownerId: auth.user.id }),
    // AND ichida: qidiruv sharti (buildContactSearchWhere) ham OR ishlatadi
    ...(hasPhone
      ? {
          AND: [
            {
              OR: [
                // SQL `phone <> ''` NULL qatorlarni ham chiqarib tashlaydi
                { phone: { not: "" } },
                { identities: { some: { phone: { not: "" } } } },
              ],
            },
          ],
        }
      : {}),
  }

  if (!q || !q.trim()) {
    const [total, contacts] = await Promise.all([
      prisma.contact.count({ where: baseWhere }),
      prisma.contact.findMany({
        where: baseWhere,
        include: { identities: true },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }) as Promise<ContactSearchRow[]>
    ])
    return NextResponse.json({ contacts, total, page, limit })
  }

  const whereWithSearch = { ...baseWhere, ...buildContactSearchWhere(q) }

  const [total, contacts] = await Promise.all([
    prisma.contact.count({ where: whereWithSearch }),
    prisma.contact.findMany({
      where: whereWithSearch,
      include: { identities: true },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }) as Promise<ContactSearchRow[]>
  ])

  const ids = contacts.map((contact: ContactSearchRow) => contact.id)
  const customFields = ids.length
    ? ((await prisma.customFieldValue.findMany({
        where: {
          workspaceId: auth.workspace.id,
          entityType: CustomFieldEntityType.contact,
          entityId: { in: ids },
        },
        include: { field: true },
      })) as ContactSearchCustomFieldRow[])
    : []

  const cfByContact = new Map<string, ContactSearchCustomFieldRow[]>()
  for (const cf of customFields) {
    const list = cfByContact.get(cf.entityId) || []
    list.push(cf)
    cfByContact.set(cf.entityId, list)
  }

  return NextResponse.json({
    contacts: contacts.map((contact: ContactSearchRow) => ({
      ...contact,
      customFields: cfByContact.get(contact.id) || [],
    })),
    total,
    page,
    limit,
  })
}
