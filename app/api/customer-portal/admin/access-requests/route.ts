import { NextRequest, NextResponse } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"

export const GET = withAuth(
  async (_req: NextRequest, auth: AuthenticatedContext) => {
    if (!(await hasResourceActionForAuth(auth, "settings", "view"))) {
      return NextResponse.json({ error: "Missing permission: settings:view" }, { status: 403 })
    }

    const requests = await prisma.customerPortalAccessGrant.findMany({
      where: { workspaceId: auth.workspace.id },
      orderBy: [{ status: "asc" }, { requestedAt: "desc" }],
      take: 100,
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
    })

    return NextResponse.json({
      requests: requests.map((request) => ({
        ...request,
        requestedAt: request.requestedAt.toISOString(),
        decidedAt: request.decidedAt?.toISOString() ?? null,
      })),
    })
  },
  { requiredModule: "tr_residence", requireCsrf: false }
)
