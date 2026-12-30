import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { switchWorkspace } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { badRequest, jsonSuccess, notFound } from "@/lib/server/responses"

const switchWorkspaceSchema = z.object({
  workspaceId: z.string().min(1).max(100),
})

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  const memberships = await prisma.workspaceMember.findMany({
    where: { userId: auth.user.id },
    select: { workspace: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  })

  return jsonSuccess({
    currentWorkspaceId: auth.workspace.id,
    workspaces: memberships.map(({ workspace }: { workspace: { id: string; name: string } }) => workspace),
  })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const parsed = switchWorkspaceSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Ish maydoni ko'rsatilmagan")
  }

  // A'zolik switchWorkspace ichida tekshiriladi.
  const switched = await switchWorkspace(auth.session.id, parsed.data.workspaceId, auth.user.id)
  if (!switched) {
    return notFound("Ish maydoni topilmadi yoki sizda unga kirish huquqi yo'q")
  }

  return jsonSuccess()
})
