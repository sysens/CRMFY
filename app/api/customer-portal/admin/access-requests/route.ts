import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { CustomerPortalAccessStatus } from "@/lib/shared/prisma-enums"

const querySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(100),
})

export const GET = withAuth(
  async (req: NextRequest, auth: AuthenticatedContext) => {
    if (!(await hasResourceActionForAuth(auth, "settings", "view"))) {
      return NextResponse.json({ error: "Missing permission: settings:view" }, { status: 403 })
    }

    const parsedQuery = querySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
    if (!parsedQuery.success) {
      return NextResponse.json({ error: "Invalid query", issues: parsedQuery.error.flatten() }, { status: 400 })
    }

    const { page, limit } = parsedQuery.data
    const where = { workspaceId: auth.workspace.id }
    const [requests, total, pendingCount] = await Promise.all([
      prisma.customerPortalAccessGrant.findMany({
        where,
        // id — bir vaqtda kelgan so'rovlar sahifalar orasida takrorlanmasligi yoki tushib qolmasligi uchun
        orderBy: [{ status: "asc" }, { requestedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          contactId: true,
          externalApp: true,
          externalUserId: true,
          externalUserEmail: true,
          status: true,
          requestedAt: true,
          decidedAt: true,
          decidedByUserId: true,
          contact: { select: { id: true, name: true, email: true, phone: true, avatarUrl: true } },
        },
      }),
      prisma.customerPortalAccessGrant.count({ where }),
      prisma.customerPortalAccessGrant.count({ where: { ...where, status: CustomerPortalAccessStatus.pending } }),
    ])

    return NextResponse.json({
      total,
      pendingCount,
      requests: requests.map((request) => ({
        ...request,
        requestedAt: request.requestedAt.toISOString(),
        decidedAt: request.decidedAt?.toISOString() ?? null,
      })),
    })
  },
  { requiredModule: "tr_residence", requireCsrf: false }
)
