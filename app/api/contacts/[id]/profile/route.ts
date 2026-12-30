import { NextRequest, NextResponse } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { getCustomerProfileForContact } from "@/lib/server/customer-profile"
import { resolveCustomerProfileAccess } from "@/lib/server/customer-profile-record"
import { prisma } from "@/lib/server/db"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"

type RouteParams = {
  id: string
}

export const GET = withAuth<RouteParams>(
  async (_req: NextRequest, auth: AuthenticatedContext, params: RouteParams) => {
    if (!(await hasResourceActionForAuth(auth, "contacts", "view"))) {
      return NextResponse.json({ error: "Missing permission: contacts:view" }, { status: 403 })
    }

    const contact = await prisma.contact.findFirst({
      where: { id: params.id, workspaceId: auth.workspace.id, deletedAt: null },
      select: { id: true, ownerId: true },
    })

    if (!contact) {
      return NextResponse.json({ error: "Kontakt topilmadi" }, { status: 404 })
    }

    if (!(await canAccessEntity(auth, contact, "contacts:view_all"))) {
      return NextResponse.json({ error: "No view access" }, { status: 403 })
    }

    const access = await resolveCustomerProfileAccess(auth, auth.workspace.id)
    const profile = await getCustomerProfileForContact(auth.workspace.id, params.id, access)
    if (!profile) {
      return NextResponse.json({ error: "Kontakt topilmadi" }, { status: 404 })
    }

    return NextResponse.json({ profile })
  },
  { requireCsrf: false }
)
