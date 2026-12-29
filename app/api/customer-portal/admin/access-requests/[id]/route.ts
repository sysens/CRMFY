import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { CustomerPortalAccessStatus } from "@/lib/shared/prisma-enums"

type RouteParams = {
  id: string
}

const updateSchema = z.object({
  status: z.enum([
    CustomerPortalAccessStatus.pending,
    CustomerPortalAccessStatus.approved,
    CustomerPortalAccessStatus.rejected,
    CustomerPortalAccessStatus.revoked,
  ]),
})

export const PATCH = withAuth<RouteParams>(
  async (req: NextRequest, auth: AuthenticatedContext, params: RouteParams) => {
    if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
      return NextResponse.json({ error: "Missing permission: settings:edit" }, { status: 403 })
    }

    const body = await req.json().catch(() => null)
    const parsed = updateSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body", issues: parsed.error.flatten() }, { status: 400 })
    }

    const existing = await prisma.customerPortalAccessGrant.findFirst({
      where: { id: params.id, workspaceId: auth.workspace.id },
      select: { id: true },
    })

    if (!existing) {
      return NextResponse.json({ error: "Access request not found" }, { status: 404 })
    }

    const request = await prisma.customerPortalAccessGrant.update({
      where: { id: existing.id },
      data: {
        status: parsed.data.status,
        decidedAt: parsed.data.status === CustomerPortalAccessStatus.pending ? null : new Date(),
        decidedByUserId: parsed.data.status === CustomerPortalAccessStatus.pending ? null : auth.user.id,
      },
      select: {
        id: true,
        status: true,
        requestedAt: true,
        decidedAt: true,
        decidedByUserId: true,
      },
    })

    return NextResponse.json({
      request: {
        ...request,
        requestedAt: request.requestedAt.toISOString(),
        decidedAt: request.decidedAt?.toISOString() ?? null,
      },
    })
  }, { requiredModule: "tr_residence" }
)
