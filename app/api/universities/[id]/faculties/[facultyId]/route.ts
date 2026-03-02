import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest, notFound } from "@/lib/server/responses"

const facultyUpdateSchema = z.object({
  name: z.string().min(2).max(200),
})

type Params = { id: string; facultyId: string }

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
    return forbidden("Missing permission: universities:edit")
  }

  const parsed = facultyUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const faculty = await prisma.faculty.findFirst({
    where: {
      id: params?.facultyId,
      university: { workspaceId: auth.workspace.id, id: params?.id },
    },
  })
  if (!faculty) return notFound("Faculty not found")

  const updated = await prisma.faculty.update({
    where: { id: params!.facultyId },
    data: { name: parsed.data.name },
  })
  return jsonSuccess({ faculty: updated })
})

export const DELETE = withAuth(async (_req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "delete"))) {
    return forbidden("Missing permission: universities:delete")
  }

  const faculty = await prisma.faculty.findFirst({
    where: {
      id: params?.facultyId,
      university: { workspaceId: auth.workspace.id, id: params?.id },
    },
  })
  if (!faculty) return notFound("Faculty not found")

  await prisma.faculty.delete({ where: { id: params!.facultyId } })
  return jsonSuccess({ success: true })
})
