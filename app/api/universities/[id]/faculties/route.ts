import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest, notFound } from "@/lib/server/responses"

const facultyCreateSchema = z.object({
  name: z.string().min(2).max(200),
})

type Params = { id: string }

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "view"))) {
    return forbidden("Missing permission: universities:view")
  }

  const university = await prisma.university.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
    select: { id: true },
  })
  if (!university) return notFound("University not found")

  const faculties = await prisma.faculty.findMany({
    where: { universityId: params!.id },
    orderBy: { name: "asc" },
  })
  return jsonSuccess({ faculties })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "create"))) {
    return forbidden("Missing permission: universities:create")
  }

  const parsed = facultyCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const university = await prisma.university.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
  })
  if (!university) return notFound("University not found")

  const faculty = await prisma.faculty.create({
    data: { universityId: params!.id, name: parsed.data.name },
  })
  return jsonSuccess({ faculty }, 201)
})
