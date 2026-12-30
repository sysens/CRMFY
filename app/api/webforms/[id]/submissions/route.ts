import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { getWebformSettingsPermissions } from "@/lib/server/webforms/admin"

type RouteParams = { id: string }

const querySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const GET = withAuth<RouteParams>(
  async (req: NextRequest, auth: AuthenticatedContext, params: RouteParams) => {
    const permissions = await getWebformSettingsPermissions(auth)
    if (!permissions.canView) {
      return NextResponse.json({ error: "Missing permission: settings:view" }, { status: 403 })
    }

    const searchParams = req.nextUrl.searchParams
    const parsedQuery = querySchema.safeParse({
      page: searchParams.get("page") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
    })
    if (!parsedQuery.success) {
      return NextResponse.json(
        { error: "Invalid query", issues: parsedQuery.error.flatten() },
        { status: 400 }
      )
    }

    const { page, limit } = parsedQuery.data

    const webform = await prisma.webform.findFirst({
      where: { id: params.id, workspaceId: auth.workspace.id, deletedAt: null },
      select: { id: true },
    })

    if (!webform) {
      return NextResponse.json({ error: "Veb-forma topilmadi" }, { status: 404 })
    }

    const where = { webformId: webform.id, workspaceId: auth.workspace.id }
    const [submissions, total] = await Promise.all([
      prisma.webformSubmission.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.webformSubmission.count({ where }),
    ])

    return NextResponse.json({
      submissions,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    })
  }
)
