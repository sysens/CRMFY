import { NextRequest } from "next/server"
import { z } from "zod"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateUniversitiesCache } from "@/lib/server/cache/workspace-cache"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest, notFound } from "@/lib/server/responses"
import { describeCatalogValidationError } from "@/lib/server/university-catalog"

const facultyCreateSchema = z.object({
  name: z.string().trim().min(2).max(200),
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
  if (!university) return notFound("Universitet topilmadi")

  const faculties = await prisma.faculty.findMany({
    where: { workspaceId: auth.workspace.id, universityId: params!.id },
    orderBy: { name: "asc" },
  })
  return jsonSuccess({ faculties })
}, { requiredModule: "education" })

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
    return forbidden("Missing permission: universities:edit")
  }

  const parsed = facultyCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(
      describeCatalogValidationError(parsed.error),
      parsed.error.flatten() as Record<string, unknown>
    )
  }

  const university = await prisma.university.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
  })
  if (!university) return notFound("Universitet topilmadi")

  const duplicateFaculty = await prisma.faculty.findFirst({
    where: {
      workspaceId: auth.workspace.id,
      universityId: params!.id,
      name: {
        equals: parsed.data.name,
        mode: "insensitive",
      },
    },
    select: { id: true },
  })
  if (duplicateFaculty) {
    return badRequest("Bu nomdagi fakultet allaqachon mavjud")
  }

  let faculty
  try {
    faculty = await prisma.faculty.create({
      data: {
        workspaceId: auth.workspace.id,
        universityId: params!.id,
        name: parsed.data.name,
      },
    })
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return badRequest("Bu nomdagi fakultet allaqachon mavjud")
    }
    throw error
  }
  await invalidateUniversitiesCache(auth.workspace.id)
  return jsonSuccess({ faculty }, 201)
}, { requiredModule: "education" })
