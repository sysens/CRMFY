import { CustomFieldEntityType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"

const SearchSchema = z.object({
  q: z.string().optional(),
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "contacts", "view"))) {
    return NextResponse.json({ error: "Missing permission: contacts:view" }, { status: 403 })
  }
  const canViewAll = await hasPermissionForAuth(auth, "contacts:view_all")

  const url = new URL(req.url)
  const validation = SearchSchema.safeParse(Object.fromEntries(url.searchParams))
  
  if (!validation.success) {
    return NextResponse.json({ error: validation.error.format() }, { status: 400 })
  }

  const { q, page, limit } = validation.data
  const skip = (page - 1) * limit

  const workspaceId = auth.workspace.id
  const baseWhere = {
    workspaceId,
    deletedAt: null,
    archivedAt: null,
    ...(canViewAll ? {} : { ownerId: auth.user.id }),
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
      })
    ])
    return NextResponse.json({ contacts, total, page, limit })
  }

  const searchTerm = q.trim()
  const whereWithSearch = {
    ...baseWhere,
    OR: [
      { name: { contains: searchTerm, mode: "insensitive" as const } },
      { phone: { contains: searchTerm, mode: "insensitive" as const } },
      { email: { contains: searchTerm, mode: "insensitive" as const } },
      {
        identities: {
          some: {
            OR: [
              { externalId: { contains: searchTerm, mode: "insensitive" as const } },
              { username: { contains: searchTerm, mode: "insensitive" as const } },
              { phone: { contains: searchTerm, mode: "insensitive" as const } },
            ],
          },
        },
      },
    ],
  }

  const [total, contacts] = await Promise.all([
    prisma.contact.count({ where: whereWithSearch }),
    prisma.contact.findMany({
      where: whereWithSearch,
      include: { identities: true },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    })
  ])

  const ids = contacts.map((c) => c.id)
  const customFields = ids.length
    ? await prisma.customFieldValue.findMany({
        where: {
          workspaceId: auth.workspace.id,
          entityType: CustomFieldEntityType.contact,
          entityId: { in: ids },
        },
        include: { field: true },
      })
    : []

  const cfByContact = new Map<string, typeof customFields>()
  for (const cf of customFields) {
    const list = cfByContact.get(cf.entityId) || []
    list.push(cf)
    cfByContact.set(cf.entityId, list)
  }

  return NextResponse.json({
    contacts: contacts.map((c) => ({ ...c, customFields: cfByContact.get(c.id) || [] })),
  })
}
