import { CustomFieldEntityType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"

const SearchSchema = z.object({
  q: z.string().optional(),
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const url = new URL(req.url)
  const validation = SearchSchema.safeParse(Object.fromEntries(url.searchParams))
  
  if (!validation.success) {
    return NextResponse.json({ error: validation.error.format() }, { status: 400 })
  }

  const { q, page, limit } = validation.data
  const skip = (page - 1) * limit

  if (!q) {
    const [total, contacts] = await Promise.all([
      prisma.contact.count({ where: { workspaceId: auth.workspace.id, archivedAt: null } }),
      prisma.contact.findMany({
        where: { workspaceId: auth.workspace.id, archivedAt: null },
        include: { identities: true },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      })
    ])
    return NextResponse.json({ contacts, total, page, limit })
  }

  const query = q.split(/\s+/).filter(Boolean).join(" | ")

  const [total, contacts] = await Promise.all([
    prisma.contact.count({
      where: {
        workspaceId: auth.workspace.id,
        archivedAt: null,
        OR: [
          { name: { search: query } },
          { phone: { search: query } },
          { email: { search: query } },
        ],
      },
    }),
    prisma.contact.findMany({
      where: {
        workspaceId: auth.workspace.id,
        archivedAt: null,
        OR: [
          { name: { search: query } },
          { phone: { search: query } },
          { email: { search: query } },
        ],
      },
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
